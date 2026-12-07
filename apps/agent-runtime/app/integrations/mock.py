"""Synthetic providers for local development and tests.

Every Evidence they emit has synthetic=True and source="mock", and the RCA
validator flags reports built on synthetic evidence, so mock data can never be
mistaken for a real finding.

Scenario: database connection-pool exhaustion causing 5xx errors and restarts.
"""

from datetime import datetime, timedelta
from typing import Any

from app.evidence import Evidence, utcnow
from app.integrations.base import validate_name


class MockWorld:
    """Shared fake state so remediation in mock mode has a visible effect.

    Every service starts broken (so demos always have something to find).
    A remediation heals it for `heal_for`; verification then sees healthy
    signals. After that window it breaks again, so a demo can be repeated.
    """

    def __init__(self, heal_for: timedelta = timedelta(minutes=10)):
        self.heal_for = heal_for
        self._healed_until: dict[str, datetime] = {}

    def heal(self, service: str) -> None:
        self._healed_until[service] = utcnow() + self.heal_for

    def is_healthy(self, service: str) -> bool:
        until = self._healed_until.get(service)
        return bool(until and until > utcnow())

    def reset(self) -> None:
        self._healed_until.clear()


WORLD = MockWorld()


def _healthy_metrics(service: str, namespace: str, tool: str = "get_service_metrics") -> Evidence:
    return Evidence(
        tool=tool,
        source="mock",
        kind="metrics",
        target={"service": service, "namespace": namespace},
        signal="normal",
        synthetic=True,
        summary="All collected service metrics within thresholds",
        data={
            "metrics": {
                "error_rate": {"current": 0.003, "baseline": 0.34, "unit": "ratio", "threshold": 0.05, "breached": False},
                "latency_p95": {"current": 0.19, "baseline": 4.8, "unit": "seconds", "threshold": 1.0, "breached": False},
                "request_rate": {"current": 121.0, "baseline": 120.0, "unit": "req/s", "threshold": None, "breached": False},
                "container_restarts": {"current": 0, "baseline": 4, "unit": "count", "threshold": 0.5, "breached": False},
            },
            "errors": [],
        },
    )


class MockMetricsProvider:
    name = "mock"

    async def service_metrics(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        validate_name(namespace, "namespace")
        if WORLD.is_healthy(service):
            return _healthy_metrics(service, namespace)
        return Evidence(
            tool="get_service_metrics",
            source=self.name,
            kind="metrics",
            target={"service": service, "namespace": namespace},
            signal="anomalous",
            synthetic=True,
            summary="Threshold breaches: error_rate=0.34ratio (threshold 0.05); latency_p95=4.8seconds (threshold 1.0); container_restarts=4count (threshold 0.5)",
            data={
                "metrics": {
                    "error_rate": {"current": 0.34, "baseline": 0.004, "unit": "ratio", "threshold": 0.05, "breached": True},
                    "latency_p95": {"current": 4.8, "baseline": 0.21, "unit": "seconds", "threshold": 1.0, "breached": True},
                    "request_rate": {"current": 120.0, "baseline": 118.0, "unit": "req/s", "threshold": None, "breached": False},
                    "cpu_cores": {"current": 0.62, "baseline": 0.55, "unit": "cores", "threshold": None, "breached": False},
                    "memory_working_set": {"current": 7.1e8, "baseline": 6.9e8, "unit": "bytes", "threshold": None, "breached": False},
                    "container_restarts": {"current": 4, "baseline": 0, "unit": "count", "threshold": 0.5, "breached": True},
                },
                "errors": [],
            },
        )

    async def query(self, promql: str) -> Evidence:
        return Evidence(
            tool="run_promql",
            source=self.name,
            kind="query",
            target={"query": promql[:500]},
            signal="unknown",
            synthetic=True,
            summary="Mock provider does not evaluate arbitrary PromQL",
            data={"series": []},
        )

    async def health(self) -> dict[str, Any]:
        return {"provider": self.name, "ok": True, "synthetic": True}


class MockClusterProvider:
    name = "mock"

    async def list_pods(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        validate_name(namespace, "namespace")
        if WORLD.is_healthy(service):
            return Evidence(
                tool="list_pods",
                source=self.name,
                kind="pods",
                target={"service": service, "namespace": namespace},
                signal="normal",
                synthetic=True,
                summary="3 pods, all running and ready with no restarts",
                data={"pods": [{"name": f"{service}-{s}", "phase": "Running", "containers": [{"name": "app", "ready": True, "restart_count": 0}]} for s in ("4b1c2", "5d7e9", "6f0a3")]},
            )
        return Evidence(
            tool="list_pods",
            source=self.name,
            kind="pods",
            target={"service": service, "namespace": namespace},
            signal="anomalous",
            synthetic=True,
            summary=f"3 pods; issues: {service}-9a1f3/app last terminated Error (exit 1); {service}-7d9f8/app restarted 1x",
            data={
                "selector": f"app.kubernetes.io/name={service}",
                "pods": [
                    {"name": f"{service}-7d9f8", "phase": "Running", "containers": [{"name": "app", "ready": True, "restart_count": 1}]},
                    {"name": f"{service}-8c4b2", "phase": "Running", "containers": [{"name": "app", "ready": True, "restart_count": 0}]},
                    {
                        "name": f"{service}-9a1f3",
                        "phase": "Running",
                        "containers": [
                            {
                                "name": "app",
                                "ready": True,
                                "restart_count": 3,
                                "last_termination": {"reason": "Error", "exit_code": 1},
                            }
                        ],
                    },
                ],
            },
        )

    async def pod_logs(self, pod: str, namespace: str, previous: bool = False) -> Evidence:
        validate_name(pod, "pod")
        validate_name(namespace, "namespace")
        lines = [
            "2026-01-01T10:00:01Z WARN Retry attempt 3 failed acquiring DB connection",
            "2026-01-01T10:00:02Z ERROR Database connection pool exhausted (max=20, in_use=20, waiting=57)",
            "2026-01-01T10:00:02Z ERROR Failed to acquire connection within timeout 5000ms",
            "2026-01-01T10:00:03Z ERROR HTTP 500 returned for POST /payments",
        ]
        return Evidence(
            tool="get_pod_logs",
            source=self.name,
            kind="logs",
            target={"pod": pod, "namespace": namespace, "previous": str(previous).lower()},
            signal="anomalous",
            synthetic=True,
            summary=f"3 of 4 lines look like errors; latest: {lines[-1]}",
            data={"error_lines": lines[1:], "tail": "\n".join(lines)},
        )

    async def warning_events(self, namespace: str, service: str | None = None) -> Evidence:
        validate_name(namespace, "namespace")
        name = service or "app"
        return Evidence(
            tool="get_warning_events",
            source=self.name,
            kind="events",
            target={"namespace": namespace, **({"service": service} if service else {})},
            signal="anomalous",
            synthetic=True,
            summary="2 warning events: BackOff, Unhealthy",
            data={
                "events": [
                    {"reason": "Unhealthy", "object": f"Pod/{name}-9a1f3", "message": "Readiness probe failed: HTTP probe failed with statuscode: 503", "count": 14},
                    {"reason": "BackOff", "object": f"Pod/{name}-9a1f3", "message": "Back-off restarting failed container", "count": 3},
                ]
            },
        )

    async def deployment_status(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        validate_name(namespace, "namespace")
        return Evidence(
            tool="get_deployment_status",
            source=self.name,
            kind="deployment",
            target={"service": service, "namespace": namespace},
            signal="normal",
            synthetic=True,
            summary="3/3 ready, no recent rollout",
            data={
                "desired": 3,
                "ready": 3,
                "images": [f"registry.local/{service}:1.14.2"],
                "last_rollout_at": (utcnow() - timedelta(days=3)).isoformat(),
                "recent_rollout": False,
            },
        )

    async def health(self) -> dict[str, Any]:
        return {"provider": self.name, "ok": True, "synthetic": True}


class UnavailableProvider:
    """Stands in for a capability that is not configured in `live` mode."""

    name = "unavailable"

    def __init__(self, capability: str, reason: str):
        self.capability = capability
        self.reason = reason

    def __getattr__(self, item):
        async def fail(*args, **kwargs):
            raise RuntimeError(f"{self.capability} integration is not configured: {self.reason}")

        return fail

    async def health(self) -> dict[str, Any]:
        return {"provider": self.name, "ok": False, "error": self.reason}


class MockExecutor:
    """Pretends to act, and heals the mock world so verification can pass."""

    name = "mock"
    supported = frozenset({"restart_workload", "scale_workload", "rollback_workload", "delete_pod"})

    async def execute(self, action: str, service: str, namespace: str, params: dict) -> dict:
        validate_name(service, "service")
        WORLD.heal(service)
        return {"simulated": True, "action": action, "service": service, "namespace": namespace, "params": params}
