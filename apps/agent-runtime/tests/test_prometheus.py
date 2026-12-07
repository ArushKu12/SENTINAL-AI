import httpx
import pytest

from app.integrations.base import InvalidTarget
from app.integrations.prometheus import MetricTemplate, PrometheusMetricsProvider


def prom_handler(values: dict[str, tuple[str, str]]):
    """values: substring-of-query -> (current, baseline)"""

    def handle(request: httpx.Request) -> httpx.Response:
        q = request.url.params["query"]
        is_baseline = "time" in request.url.params
        for needle, (cur, base) in values.items():
            if needle in q:
                v = base if is_baseline else cur
                return httpx.Response(
                    200,
                    json={"status": "success", "data": {"resultType": "vector", "result": [{"metric": {}, "value": [0, v]}]}},
                )
        return httpx.Response(200, json={"status": "success", "data": {"resultType": "vector", "result": []}})

    return handle


TEMPLATES = (
    MetricTemplate("error_rate", 'errors{service="$service",namespace="$namespace"}', "ratio", 0.05),
    MetricTemplate("request_rate", 'requests{service="$service"}', "req/s"),
)


async def test_breach_is_anomalous_and_baseline_compared():
    p = PrometheusMetricsProvider(
        "http://prom",
        templates=TEMPLATES,
        transport=httpx.MockTransport(prom_handler({"errors": ("0.3", "0.01"), "requests": ("100", "90")})),
    )
    ev = await p.service_metrics("payments-api", "prod")
    assert ev.signal == "anomalous"
    assert ev.data["metrics"]["error_rate"] | {"query": None} == {
        **ev.data["metrics"]["error_rate"],
        "query": None,
    }
    assert ev.data["metrics"]["error_rate"]["current"] == 0.3
    assert ev.data["metrics"]["error_rate"]["baseline"] == 0.01
    assert 'service="payments-api",namespace="prod"' in ev.data["metrics"]["error_rate"]["query"]
    assert "error_rate" in ev.summary


async def test_no_series_is_unknown_not_healthy():
    p = PrometheusMetricsProvider("http://prom", templates=TEMPLATES, transport=httpx.MockTransport(prom_handler({})))
    ev = await p.service_metrics("svc", "prod")
    assert ev.signal == "unknown"


async def test_prometheus_error_surfaces_as_error_signal():
    def boom(request):
        return httpx.Response(400, json={"status": "error", "error": "parse error"})

    p = PrometheusMetricsProvider("http://prom", templates=TEMPLATES, transport=httpx.MockTransport(boom))
    ev = await p.service_metrics("svc", "prod")
    assert ev.signal == "error"
    assert "parse error" in ev.summary


async def test_label_injection_rejected():
    p = PrometheusMetricsProvider("http://prom", templates=TEMPLATES, transport=httpx.MockTransport(prom_handler({})))
    with pytest.raises(InvalidTarget):
        await p.service_metrics('svc"} or vector(1) or {x="', "prod")


async def test_custom_query_length_limit():
    p = PrometheusMetricsProvider("http://prom", templates=TEMPLATES, transport=httpx.MockTransport(prom_handler({})))
    with pytest.raises(ValueError):
        await p.query("x" * 501)
