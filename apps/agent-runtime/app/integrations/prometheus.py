"""Read-only Prometheus adapter (HTTP API v1, instant queries only)."""

import re
from dataclasses import dataclass
from datetime import timedelta
from string import Template
from typing import Any

import httpx

from app.evidence import Evidence, utcnow
from app.integrations.base import validate_name


@dataclass(frozen=True)
class MetricTemplate:
    name: str
    promql: str  # string.Template: $service, $namespace
    unit: str
    # Value above which the metric is considered anomalous (None = informational).
    threshold: float | None = None


# Defaults assume common conventions (http_requests_total with a `service`
# label, cAdvisor container metrics, kube-state-metrics). Every org's label
# names differ, so these are meant to be overridden per environment.
DEFAULT_TEMPLATES: tuple[MetricTemplate, ...] = (
    MetricTemplate(
        "error_rate",
        'sum(rate(http_requests_total{namespace="$namespace",service="$service",status=~"5.."}[$window]))'
        ' / clamp_min(sum(rate(http_requests_total{namespace="$namespace",service="$service"}[$window])), 1e-9)',
        "ratio",
        0.05,
    ),
    MetricTemplate(
        "latency_p95",
        "histogram_quantile(0.95, sum by (le) (rate("
        'http_request_duration_seconds_bucket{namespace="$namespace",service="$service"}[$window])))',
        "seconds",
        1.0,
    ),
    MetricTemplate(
        "request_rate",
        'sum(rate(http_requests_total{namespace="$namespace",service="$service"}[$window]))',
        "req/s",
    ),
    MetricTemplate(
        "cpu_cores",
        'sum(rate(container_cpu_usage_seconds_total{namespace="$namespace",pod=~"$service-.*",container!=""}[$window]))',
        "cores",
    ),
    MetricTemplate(
        "memory_working_set",
        'sum(container_memory_working_set_bytes{namespace="$namespace",pod=~"$service-.*",container!=""})',
        "bytes",
    ),
    MetricTemplate(
        "container_restarts",
        'sum(increase(kube_pod_container_status_restarts_total{namespace="$namespace",pod=~"$service-.*"}[$window]))',
        "count",
        0.5,
    ),
)

MAX_PROMQL_LENGTH = 500
MAX_SERIES = 20


class PrometheusError(RuntimeError):
    pass


class PrometheusMetricsProvider:
    name = "prometheus"

    def __init__(
        self,
        base_url: str,
        *,
        bearer_token: str | None = None,
        timeout: float = 10.0,
        baseline_offset_minutes: int = 60,
        templates: tuple[MetricTemplate, ...] = DEFAULT_TEMPLATES,
        rate_window: str = "5m",
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        headers = {"Authorization": f"Bearer {bearer_token}"} if bearer_token else {}
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            headers=headers,
            timeout=timeout,
            transport=transport,
        )
        self._baseline = timedelta(minutes=baseline_offset_minutes)
        self._templates = templates
        if not re.fullmatch(r"\d+[smh]", rate_window):
            raise ValueError(f"invalid rate window {rate_window!r}")
        self._window = rate_window

    async def _instant(self, promql: str, at=None) -> list[dict[str, Any]]:
        params = {"query": promql}
        if at is not None:
            params["time"] = f"{at.timestamp():.3f}"
        resp = await self._client.get("/api/v1/query", params=params)
        try:
            body = resp.json()
        except ValueError as exc:
            raise PrometheusError(f"HTTP {resp.status_code}: non-JSON response") from exc
        if resp.status_code != 200 or body.get("status") != "success":
            raise PrometheusError(body.get("error") or f"HTTP {resp.status_code}")
        result = body["data"]["result"]
        if body["data"].get("resultType") == "scalar":
            return [{"metric": {}, "value": result}]
        return result

    @staticmethod
    def _scalar(series: list[dict[str, Any]]) -> float | None:
        if not series:
            return None
        try:
            value = float(series[0]["value"][1])
        except (KeyError, IndexError, TypeError, ValueError):
            return None
        return None if value != value else value  # NaN -> None

    async def service_metrics(self, service: str, namespace: str) -> Evidence:
        validate_name(service, "service")
        validate_name(namespace, "namespace")
        now = utcnow()
        baseline_at = now - self._baseline
        metrics: dict[str, Any] = {}
        anomalies: list[str] = []
        errors: list[str] = []

        for tpl in self._templates:
            promql = Template(tpl.promql).substitute(service=service, namespace=namespace, window=self._window)
            try:
                current = self._scalar(await self._instant(promql))
                baseline = self._scalar(await self._instant(promql, at=baseline_at))
            except (httpx.HTTPError, PrometheusError) as exc:
                errors.append(f"{tpl.name}: {exc}")
                continue
            breached = tpl.threshold is not None and current is not None and current > tpl.threshold
            metrics[tpl.name] = {
                "current": current,
                "baseline": baseline,
                "baseline_offset_minutes": int(self._baseline.total_seconds() // 60),
                "unit": tpl.unit,
                "threshold": tpl.threshold,
                "breached": breached,
                "query": promql,
            }
            if breached:
                anomalies.append(f"{tpl.name}={current:.4g}{tpl.unit} (threshold {tpl.threshold})")

        have_data = any(m["current"] is not None for m in metrics.values())
        if anomalies:
            signal, summary = "anomalous", "Threshold breaches: " + "; ".join(anomalies)
        elif have_data:
            signal, summary = "normal", "All collected service metrics within thresholds"
        elif errors and not metrics:
            signal, summary = "error", "Prometheus queries failed: " + "; ".join(errors[:3])
        else:
            signal, summary = "unknown", "No series matched; metric names or labels may differ for this service"

        return Evidence(
            tool="get_service_metrics",
            source=self.name,
            kind="metrics",
            target={"service": service, "namespace": namespace},
            signal=signal,
            summary=summary,
            data={"metrics": metrics, "errors": errors},
        )

    async def query(self, promql: str) -> Evidence:
        promql = (promql or "").strip()
        if not promql or len(promql) > MAX_PROMQL_LENGTH:
            raise ValueError(f"PromQL must be 1..{MAX_PROMQL_LENGTH} characters")
        series = await self._instant(promql)
        trimmed = [
            {"labels": s.get("metric", {}), "value": s.get("value", [None, None])[1]}
            for s in series[:MAX_SERIES]
        ]
        return Evidence(
            tool="run_promql",
            source=self.name,
            kind="query",
            target={"query": promql},
            signal="unknown",  # arbitrary query: no threshold to judge against
            summary=f"{len(series)} series returned" + (f" (showing {MAX_SERIES})" if len(series) > MAX_SERIES else ""),
            data={"series": trimmed},
        )

    async def health(self) -> dict[str, Any]:
        try:
            resp = await self._client.get("/-/ready")
            return {"provider": self.name, "ok": resp.status_code == 200, "status_code": resp.status_code}
        except httpx.HTTPError as exc:
            return {"provider": self.name, "ok": False, "error": str(exc)}

    async def aclose(self) -> None:
        await self._client.aclose()
