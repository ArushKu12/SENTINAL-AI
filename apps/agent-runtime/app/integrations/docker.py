"""Docker adapter: investigate and remediate plain Docker / Docker Compose hosts.

Maps SENTINEL's cluster vocabulary onto Docker:
  service    -> containers with label com.docker.compose.service=<service>
                (fallback: label sentinel.service=<service>, then name prefix)
  pod        -> a container
  namespace  -> recorded for context only (Docker has no namespaces)
  deployment -> the containers' image and creation time
"""

import asyncio
import re
from datetime import datetime, timedelta
from typing import Any, Callable

from app.evidence import Evidence, utcnow
from app.integrations.base import InvalidTarget
from app.integrations.kubernetes import ERROR_LINE, MAX_LOG_CHARS

_CONTAINER_NAME = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$")
BAD_EVENTS = {"die", "oom", "kill", "health_status: unhealthy"}


def validate_container_name(value: str, field: str) -> str:
    if not isinstance(value, str) or not _CONTAINER_NAME.match(value):
        raise InvalidTarget(f"invalid {field}: {value!r}")
    return value


def _parse_ts(value: str | None) -> datetime | None:
    if not value or value.startswith("0001-"):
        return None
    try:  # Docker gives nanoseconds; trim to microseconds for fromisoformat
        head, _, frac = value.rstrip("Z").partition(".")
        return datetime.fromisoformat(f"{head}.{(frac + '000000')[:6]}+00:00")
    except ValueError:
        return None


class DockerClusterProvider:
    name = "docker"

    def __init__(self, client_factory: Callable[[], Any] | None = None, log_tail_lines: int = 200):
        self._factory = client_factory
        self._client = None
        self._tail = log_tail_lines

    def _docker(self):
        if self._client is None:
            if self._factory:
                self._client = self._factory()
            else:
                import docker

                self._client = docker.from_env()
        return self._client

    async def _run(self, fn: Callable[[], Any]):
        return await asyncio.to_thread(fn)

    def _containers_sync(self, service: str) -> tuple[str, list]:
        c = self._docker()
        for label in (f"com.docker.compose.service={service}", f"sentinel.service={service}"):
            found = c.containers.list(all=True, filters={"label": label})
            if found:
                return label, found
        found = [x for x in c.containers.list(all=True, filters={"name": service}) if x.name.startswith(service)]
        return f"name^={service}", found

    async def list_pods(self, service: str, namespace: str) -> Evidence:
        validate_container_name(service, "service")
        selector, containers = await self._run(lambda: self._containers_sync(service))
        rows, problems = [], []
        for ct in containers:
            st = ct.attrs.get("State", {})
            health = (st.get("Health") or {}).get("Status")
            restarts = ct.attrs.get("RestartCount", 0)
            row = {
                "name": ct.name,
                "status": st.get("Status"),
                "health": health,
                "restart_count": restarts,
                "exit_code": st.get("ExitCode"),
                "oom_killed": st.get("OOMKilled", False),
                "started_at": st.get("StartedAt"),
                "image": ct.attrs.get("Config", {}).get("Image"),
            }
            rows.append(row)
            if row["status"] != "running":
                problems.append(f"{ct.name} is {row['status']} (exit {row['exit_code']})")
            if health == "unhealthy":
                problems.append(f"{ct.name} healthcheck unhealthy")
            if row["oom_killed"]:
                problems.append(f"{ct.name} OOMKilled")
            if restarts:
                problems.append(f"{ct.name} restarted {restarts}x by its restart policy")

        if not containers:
            signal, summary = "unknown", f"No containers found for {service}"
        elif problems:
            signal, summary = "anomalous", f"{len(containers)} containers; issues: " + "; ".join(problems[:6])
        else:
            signal, summary = "normal", f"{len(containers)} containers running" + (", healthy" if any(r["health"] for r in rows) else "")
        return Evidence(
            tool="list_pods",
            source=self.name,
            kind="pods",
            target={"service": service, "namespace": namespace},
            signal=signal,
            summary=summary,
            data={"selector": selector, "containers": rows},
        )

    async def pod_logs(self, pod: str, namespace: str, previous: bool = False) -> Evidence:
        validate_container_name(pod, "pod")

        def read() -> str:
            raw = self._docker().containers.get(pod).logs(tail=self._tail, timestamps=True)
            return raw.decode("utf-8", errors="replace")

        lines = (await self._run(read)).splitlines()
        error_lines = [ln for ln in lines if ERROR_LINE.search(ln)]
        tail = "\n".join(lines)
        if len(tail) > MAX_LOG_CHARS:
            tail = "...(earlier lines truncated)\n" + tail[-MAX_LOG_CHARS:]
        return Evidence(
            tool="get_pod_logs",
            source=self.name,
            kind="logs",
            target={"pod": pod, "namespace": namespace, "previous": str(previous).lower()},
            signal="anomalous" if error_lines else ("normal" if lines else "unknown"),
            summary=f"{len(error_lines)} of {len(lines)} lines look like errors"
            + (f"; latest: {error_lines[-1][:200]}" if error_lines else ""),
            data={"error_lines": error_lines[-20:], "tail": tail},
        )

    async def warning_events(self, namespace: str, service: str | None = None) -> Evidence:
        if service:
            validate_container_name(service, "service")
        now = utcnow()

        def read() -> list[dict]:
            stream = self._docker().events(
                since=int((now - timedelta(hours=1)).timestamp()),
                until=int(now.timestamp()),
                decode=True,
                filters={"type": "container"},
            )
            out = []
            for ev in stream:
                attrs = (ev.get("Actor") or {}).get("Attributes") or {}
                name = attrs.get("name", "")
                if ev.get("Action") not in BAD_EVENTS:
                    continue
                if service and attrs.get("com.docker.compose.service") != service and not name.startswith(service):
                    continue
                out.append({"reason": ev.get("Action"), "object": f"container/{name}", "time": ev.get("time"), "exit_code": attrs.get("exitCode")})
            return out[-20:]

        events = await self._run(read)
        reasons = sorted({e["reason"] for e in events})
        return Evidence(
            tool="get_warning_events",
            source=self.name,
            kind="events",
            target={"namespace": namespace, **({"service": service} if service else {})},
            signal="anomalous" if events else "normal",
            summary=f"{len(events)} container events in the last hour: {', '.join(reasons)}" if events else "No container failure events in the last hour",
            data={"events": events},
        )

    async def deployment_status(self, service: str, namespace: str) -> Evidence:
        validate_container_name(service, "service")
        _, containers = await self._run(lambda: self._containers_sync(service))
        if not containers:
            return Evidence(
                tool="get_deployment_status", source=self.name, kind="deployment",
                target={"service": service, "namespace": namespace}, signal="unknown",
                summary=f"No containers found for {service}", data=None,
            )
        created = [_parse_ts(c.attrs.get("Created")) for c in containers]
        last = max((c for c in created if c), default=None)
        running = sum(1 for c in containers if c.attrs.get("State", {}).get("Status") == "running")
        images = sorted({c.attrs.get("Config", {}).get("Image") for c in containers})
        recent = bool(last and utcnow() - last < timedelta(hours=1))
        # A freshly created container is normal on Docker (compose up recreates
        # them), so recency is reported as data but only "not running" is anomalous.
        return Evidence(
            tool="get_deployment_status",
            source=self.name,
            kind="deployment",
            target={"service": service, "namespace": namespace},
            signal="anomalous" if running < len(containers) else "normal",
            summary=f"{running}/{len(containers)} containers running; image {', '.join(images)}; created {last.isoformat() if last else 'unknown'}",
            data={"desired": len(containers), "ready": running, "images": images, "last_rollout_at": last.isoformat() if last else None, "recent_rollout": recent},
        )

    async def health(self) -> dict[str, Any]:
        try:
            info = await self._run(lambda: self._docker().version())
            return {"provider": self.name, "ok": True, "server_version": info.get("Version")}
        except Exception as exc:
            return {"provider": self.name, "ok": False, "error": str(exc)[:300]}


class DockerActionExecutor:
    """Docker has no rollouts or replica controllers outside Swarm, so only a
    restart is supported. Requires write access to the Docker socket."""

    name = "docker"
    supported = frozenset({"restart_workload"})

    def __init__(self, provider: DockerClusterProvider):
        self._p = provider

    async def execute(self, action: str, service: str, namespace: str, params: dict) -> dict:
        validate_container_name(service, "service")
        if action != "restart_workload":
            raise ValueError(f"docker executor does not support {action}")

        def restart() -> list[str]:
            _, containers = self._p._containers_sync(service)
            if not containers:
                raise RuntimeError(f"no containers found for {service}")
            for ct in containers:
                ct.restart(timeout=10)
            return [c.name for c in containers]

        names = await self._p._run(restart)
        return {"restarted": names}
