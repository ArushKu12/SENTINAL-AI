"""Integration registry: decides which adapter backs each capability."""

from dataclasses import dataclass
from typing import Any

from app.config import Settings
from app.integrations.base import ActionExecutor, ClusterProvider, MetricsProvider
from app.integrations.docker import DockerActionExecutor, DockerClusterProvider
from app.integrations.kubernetes import KubernetesActionExecutor, KubernetesClusterProvider
from app.integrations.mock import MockClusterProvider, MockExecutor, MockMetricsProvider, UnavailableProvider
from app.integrations.prometheus import PrometheusMetricsProvider


@dataclass
class IntegrationRegistry:
    metrics: MetricsProvider
    cluster: ClusterProvider
    # The write side. Chosen to match the cluster provider, so SENTINEL only ever
    # acts on the same system it investigated.
    executor: ActionExecutor | None = None

    @classmethod
    def from_settings(cls, s: Settings) -> "IntegrationRegistry":
        mode = s.integrations_mode

        if mode == "mock":
            metrics: Any = MockMetricsProvider()
        elif s.prometheus_url:
            metrics = PrometheusMetricsProvider(
                s.prometheus_url,
                bearer_token=s.prometheus_bearer_token,
                timeout=s.prometheus_timeout_seconds,
                baseline_offset_minutes=s.prometheus_baseline_offset_minutes,
                rate_window=s.prometheus_rate_window,
            )
        elif mode == "live":
            metrics = UnavailableProvider("metrics", "PROMETHEUS_URL is not set")
        else:
            metrics = MockMetricsProvider()

        executor: Any = None
        if mode == "mock":
            cluster: Any = MockClusterProvider()
            executor = MockExecutor()
        elif s.kubernetes_enabled:
            cluster = KubernetesClusterProvider.from_settings(s)
            executor = KubernetesActionExecutor(cluster, max_replicas=s.remediation_max_replicas)
        elif s.docker_enabled:
            cluster = DockerClusterProvider(log_tail_lines=s.docker_log_tail_lines)
            executor = DockerActionExecutor(cluster)
        elif mode == "live":
            cluster = UnavailableProvider("cluster", "set KUBERNETES_ENABLED or DOCKER_ENABLED")
        else:
            cluster = MockClusterProvider()
            executor = MockExecutor()

        return cls(metrics=metrics, cluster=cluster, executor=executor)

    def describe(self) -> dict[str, str]:
        return {
            "metrics": self.metrics.name,
            "cluster": self.cluster.name,
            "executor": self.executor.name if self.executor else "none",
        }

    def supported_actions(self, s: Settings) -> list[str]:
        """Actions this runtime could execute right now (executor ∩ allowlist)."""
        if not self.executor:
            return []
        return sorted(self.executor.supported & set(s.remediation_allowed_actions))

    async def health(self) -> dict[str, Any]:
        return {
            "metrics": await self.metrics.health(),
            "cluster": await self.cluster.health(),
        }

    async def aclose(self) -> None:
        close = getattr(self.metrics, "aclose", None)
        if close:
            await close()
