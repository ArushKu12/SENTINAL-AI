"""Read-only Kubernetes adapter.

Uses only get/list/log verbs. Pair it with a ClusterRole that grants exactly
those (see docs in the README) so read-only is enforced by the API server,
not just by this code.
"""

import asyncio
import re
from datetime import datetime, timedelta
from typing import Any, Callable

from app.evidence import Evidence, utcnow
from app.integrations.base import InvalidTarget, validate_name

BAD_WAITING_REASONS = {
    "CrashLoopBackOff",
    "ImagePullBackOff",
    "ErrImagePull",
    "CreateContainerConfigError",
    "CreateContainerError",
    "InvalidImageName",
    "RunContainerError",
}
BAD_TERMINATION_REASONS = {"OOMKilled", "Error", "ContainerCannotRun", "DeadlineExceeded"}
ERROR_LINE = re.compile(r"\b(error|exception|fatal|panic|traceback|refused|timeout|timed out)\b", re.I)
RECENT_ROLLOUT_WINDOW = timedelta(hours=1)
MAX_LOG_CHARS = 6000
MAX_EVENTS = 20


def _ts(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


class KubernetesClusterProvider:
    name = "kubernetes"

    def __init__(
        self,
        *,
        core_api: Any = None,
        apps_api: Any = None,
        version_api: Any = None,
        loader: Callable[[], None] | None = None,
        allowed_namespaces: list[str] | None = None,
        service_selectors: list[str] | None = None,
        log_tail_lines: int = 200,
    ):
        self._core = core_api
        self._apps = apps_api
        self._version = version_api
        self._loader = loader
        self._allowed = set(allowed_namespaces or [])
        self._selectors = service_selectors or ["app.kubernetes.io/name={service}", "app={service}"]
        self._tail = log_tail_lines

    @classmethod
    def from_settings(cls, settings) -> "KubernetesClusterProvider":
        def load() -> None:
            from kubernetes import config as kconfig

            if settings.kubernetes_in_cluster:
                kconfig.load_incluster_config()
            else:
                kconfig.load_kube_config(context=settings.kubernetes_context)

        return cls(
            loader=load,
            allowed_namespaces=settings.kubernetes_allowed_namespaces,
            service_selectors=settings.kubernetes_service_selectors,
            log_tail_lines=settings.kubernetes_log_tail_lines,
        )

    # -- plumbing ----------------------------------------------------------

    def _ensure_clients(self) -> None:
        if self._core is not None:
            return
        from kubernetes import client

        if self._loader:
            self._loader()
        self._core = client.CoreV1Api()
        self._apps = client.AppsV1Api()
        self._version = client.VersionApi()

    async def _call(self, fn_name: str, api: str, *args, **kwargs):
        # The official client is synchronous; run it off the event loop.
        def run():
            self._ensure_clients()
            target = {"core": self._core, "apps": self._apps, "version": self._version}[api]
            return getattr(target, fn_name)(*args, **kwargs)

        return await asyncio.to_thread(run)

    def _check_namespace(self, namespace: str) -> str:
        validate_name(namespace, "namespace")
        if self._allowed and namespace not in self._allowed:
            raise InvalidTarget(f"namespace {namespace!r} is not in the allowed list")
        return namespace

    async def _pods_for_service(self, service: str, namespace: str):
        for template in self._selectors:
            selector = template.format(service=service)
            pods = await self._call("list_namespaced_pod", "core", namespace, label_selector=selector)
            if pods.items:
                return selector, pods.items
        return None, []

    # -- capabilities ------------------------------------------------------

    async def list_pods(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        self._check_namespace(namespace)
        selector, items = await self._pods_for_service(service, namespace)

        pods: list[dict[str, Any]] = []
        problems: list[str] = []
        for pod in items:
            containers = []
            for cs in pod.status.container_statuses or []:
                waiting = cs.state.waiting if cs.state else None
                last_term = cs.last_state.terminated if cs.last_state else None
                info = {
                    "name": cs.name,
                    "ready": cs.ready,
                    "restart_count": cs.restart_count,
                    "waiting_reason": waiting.reason if waiting else None,
                    "last_termination": (
                        {
                            "reason": last_term.reason,
                            "exit_code": last_term.exit_code,
                            "finished_at": _ts(last_term.finished_at),
                        }
                        if last_term
                        else None
                    ),
                }
                containers.append(info)
                if info["waiting_reason"] in BAD_WAITING_REASONS:
                    problems.append(f"{pod.metadata.name}/{cs.name} {info['waiting_reason']}")
                if last_term and last_term.reason in BAD_TERMINATION_REASONS:
                    problems.append(
                        f"{pod.metadata.name}/{cs.name} last terminated {last_term.reason} (exit {last_term.exit_code})"
                    )
                elif cs.restart_count:
                    problems.append(f"{pod.metadata.name}/{cs.name} restarted {cs.restart_count}x")
                if not cs.ready and pod.status.phase == "Running":
                    problems.append(f"{pod.metadata.name}/{cs.name} not ready")
            if pod.status.phase not in ("Running", "Succeeded"):
                problems.append(f"{pod.metadata.name} phase={pod.status.phase}")
            pods.append(
                {
                    "name": pod.metadata.name,
                    "phase": pod.status.phase,
                    "node": pod.spec.node_name if pod.spec else None,
                    "started_at": _ts(pod.status.start_time),
                    "containers": containers,
                }
            )

        if not items:
            signal, summary = "unknown", f"No pods matched any selector for {service} in {namespace}"
        elif problems:
            signal, summary = "anomalous", f"{len(items)} pods; issues: " + "; ".join(problems[:6])
        else:
            signal, summary = "normal", f"{len(items)} pods, all running and ready with no restarts"

        return Evidence(
            tool="list_pods",
            source=self.name,
            kind="pods",
            target={"service": service, "namespace": namespace},
            signal=signal,
            summary=summary,
            data={"selector": selector, "pods": pods},
        )

    async def pod_logs(self, pod: str, namespace: str, previous: bool = False) -> Evidence:
        validate_name(pod, "pod")
        self._check_namespace(namespace)
        raw: str = await self._call(
            "read_namespaced_pod_log",
            "core",
            pod,
            namespace,
            tail_lines=self._tail,
            previous=previous,
            timestamps=True,
        )
        lines = raw.splitlines()
        error_lines = [ln for ln in lines if ERROR_LINE.search(ln)]
        tail = "\n".join(lines)
        if len(tail) > MAX_LOG_CHARS:
            tail = "...(earlier lines truncated)\n" + tail[-MAX_LOG_CHARS:]
        signal = "anomalous" if error_lines else ("normal" if lines else "unknown")
        which = "previous container" if previous else "current container"
        summary = (
            f"{len(error_lines)} of {len(lines)} lines ({which}) look like errors"
            + (f"; latest: {error_lines[-1][:200]}" if error_lines else "")
        )
        return Evidence(
            tool="get_pod_logs",
            source=self.name,
            kind="logs",
            target={"pod": pod, "namespace": namespace, "previous": str(previous).lower()},
            signal=signal,
            summary=summary,
            data={"error_lines": error_lines[-20:], "tail": tail},
        )

    async def warning_events(self, namespace: str, service: str | None = None) -> Evidence:
        self._check_namespace(namespace)
        if service:
            validate_name(service, "service")
        resp = await self._call("list_namespaced_event", "core", namespace, field_selector="type=Warning")
        events = []
        for ev in resp.items:
            obj = ev.involved_object
            if service and obj and obj.name and not obj.name.startswith(service):
                continue
            last = ev.last_timestamp or ev.event_time or ev.first_timestamp
            events.append(
                {
                    "reason": ev.reason,
                    "object": f"{obj.kind}/{obj.name}" if obj else None,
                    "message": (ev.message or "")[:300],
                    "count": ev.count,
                    "last_seen": _ts(last),
                }
            )
        events.sort(key=lambda e: e["last_seen"] or "", reverse=True)
        events = events[:MAX_EVENTS]
        reasons = sorted({e["reason"] for e in events if e["reason"]})
        return Evidence(
            tool="get_warning_events",
            source=self.name,
            kind="events",
            target={"namespace": namespace, **({"service": service} if service else {})},
            signal="anomalous" if events else "normal",
            summary=(f"{len(events)} warning events: {', '.join(reasons)}" if events else "No warning events"),
            data={"events": events},
        )

    async def deployment_status(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        self._check_namespace(namespace)
        try:
            dep = await self._call("read_namespaced_deployment", "apps", service, namespace)
        except Exception as exc:  # kubernetes.client.ApiException, kept generic for testability
            if getattr(exc, "status", None) == 404:
                return Evidence(
                    tool="get_deployment_status",
                    source=self.name,
                    kind="deployment",
                    target={"service": service, "namespace": namespace},
                    signal="unknown",
                    summary=f"No deployment named {service} in {namespace}",
                    data=None,
                )
            raise

        st = dep.status
        desired = dep.spec.replicas or 0
        images = [c.image for c in dep.spec.template.spec.containers]
        conditions = [
            {"type": c.type, "status": c.status, "reason": c.reason, "message": (c.message or "")[:200]}
            for c in (st.conditions or [])
        ]

        # The newest ReplicaSet's creation time is when the last rollout began.
        last_rollout = None
        selector = ",".join(f"{k}={v}" for k, v in (dep.spec.selector.match_labels or {}).items())
        if selector:
            rs_list = await self._call("list_namespaced_replica_set", "apps", namespace, label_selector=selector)
            stamps = [rs.metadata.creation_timestamp for rs in rs_list.items if rs.metadata.creation_timestamp]
            last_rollout = max(stamps) if stamps else None
        recent_rollout = bool(last_rollout and utcnow() - last_rollout < RECENT_ROLLOUT_WINDOW)

        unavailable = st.unavailable_replicas or 0
        issues = []
        if unavailable:
            issues.append(f"{unavailable}/{desired} replicas unavailable")
        for c in conditions:
            if c["status"] == "False":
                issues.append(f"{c['type']}=False ({c['reason']})")
        if recent_rollout:
            issues.append(f"rollout started {_ts(last_rollout)} (within the last hour)")

        return Evidence(
            tool="get_deployment_status",
            source=self.name,
            kind="deployment",
            target={"service": service, "namespace": namespace},
            signal="anomalous" if issues else "normal",
            summary=("; ".join(issues) if issues else f"{st.ready_replicas or 0}/{desired} ready, no recent rollout"),
            data={
                "desired": desired,
                "ready": st.ready_replicas or 0,
                "updated": st.updated_replicas or 0,
                "available": st.available_replicas or 0,
                "unavailable": unavailable,
                "images": images,
                "revision": (dep.metadata.annotations or {}).get("deployment.kubernetes.io/revision"),
                "last_rollout_at": _ts(last_rollout),
                "recent_rollout": recent_rollout,
                "conditions": conditions,
            },
        )

    async def health(self) -> dict[str, Any]:
        try:
            info = await self._call("get_code", "version")
            return {"provider": self.name, "ok": True, "server_version": getattr(info, "git_version", None)}
        except Exception as exc:
            return {"provider": self.name, "ok": False, "error": str(exc)[:300]}


class KubernetesActionExecutor:
    """Remediation on Kubernetes. Needs the `sentinel-remediator` role
    (infra/k8s/sentinel-remediator-rbac.yaml): patch deployments, delete pods."""

    name = "kubernetes"
    supported = frozenset({"restart_workload", "scale_workload", "rollback_workload", "delete_pod"})

    def __init__(self, provider: KubernetesClusterProvider, max_replicas: int = 20):
        self._p = provider
        self._max_replicas = max_replicas

    async def execute(self, action: str, service: str, namespace: str, params: dict) -> dict:
        validate_name(service, "service")
        self._p._check_namespace(namespace)
        if action == "restart_workload":
            stamp = utcnow().isoformat()
            body = {"spec": {"template": {"metadata": {"annotations": {"kubectl.kubernetes.io/restartedAt": stamp}}}}}
            await self._p._call("patch_namespaced_deployment", "apps", service, namespace, body)
            return {"deployment": service, "restartedAt": stamp}

        if action == "scale_workload":
            replicas = int(params.get("replicas") or 0)
            if not 1 <= replicas <= self._max_replicas:
                raise ValueError(f"replicas must be between 1 and {self._max_replicas}")
            await self._p._call(
                "patch_namespaced_deployment_scale", "apps", service, namespace, {"spec": {"replicas": replicas}}
            )
            return {"deployment": service, "replicas": replicas}

        if action == "rollback_workload":
            dep = await self._p._call("read_namespaced_deployment", "apps", service, namespace)
            selector = ",".join(f"{k}={v}" for k, v in (dep.spec.selector.match_labels or {}).items())
            rs_list = await self._p._call("list_namespaced_replica_set", "apps", namespace, label_selector=selector)
            rev = lambda rs: int((rs.metadata.annotations or {}).get("deployment.kubernetes.io/revision", "0"))
            ordered = sorted(rs_list.items, key=rev, reverse=True)
            if len(ordered) < 2:
                raise RuntimeError("no previous revision to roll back to")
            previous = ordered[1]
            from kubernetes import client

            template = client.ApiClient().sanitize_for_serialization(previous.spec.template)
            template.get("metadata", {}).get("labels", {}).pop("pod-template-hash", None)
            await self._p._call(
                "patch_namespaced_deployment", "apps", service, namespace, {"spec": {"template": template}}
            )
            return {"deployment": service, "rolled_back_to_revision": rev(previous)}

        if action == "delete_pod":
            pod = str(params.get("pod") or "")
            validate_name(pod, "pod")
            # Safety: only pods that belong to the target service may be deleted.
            _, pods = await self._p._pods_for_service(service, namespace)
            if pod not in {p.metadata.name for p in pods}:
                raise ValueError(f"pod {pod} does not belong to service {service}")
            await self._p._call("delete_namespaced_pod", "core", pod, namespace)
            return {"deleted_pod": pod}

        raise ValueError(f"unsupported action {action}")
