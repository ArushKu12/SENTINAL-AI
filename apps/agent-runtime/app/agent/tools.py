"""Agent tools, generated from the integration registry.

Each tool is a thin, typed wrapper around one provider capability. The
LangChain tool objects exist only so the model gets a JSON schema to call;
execution goes through `handlers`, which return Evidence (not strings) so the
graph can store structured evidence alongside the text the model reads.
"""

from dataclasses import dataclass
from typing import Awaitable, Callable

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field

from app.evidence import Evidence
from app.integrations.registry import IntegrationRegistry


class ServiceTarget(BaseModel):
    service: str = Field(description="Service / deployment name, e.g. payments-api")
    namespace: str = Field(description="Kubernetes namespace")


class PodTarget(BaseModel):
    pod: str = Field(description="Exact pod name as returned by list_pods")
    namespace: str = Field(description="Kubernetes namespace")
    previous: bool = Field(False, description="Read logs of the previous (crashed) container instead of the current one")


class EventsTarget(BaseModel):
    namespace: str = Field(description="Kubernetes namespace")
    service: str | None = Field(None, description="Optional: only events for objects whose name starts with this")


class PromQLQuery(BaseModel):
    query: str = Field(description="A single PromQL instant query (max 500 chars)")


Handler = Callable[..., Awaitable[Evidence]]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    args_schema: type[BaseModel]
    kind: str


SPECS: tuple[ToolSpec, ...] = (
    ToolSpec(
        "get_service_metrics",
        "Golden signals for a service from metrics: error rate, p95 latency, request rate, CPU, memory, "
        "container restarts. Each value is compared with a baseline from an hour earlier. Usually the first call.",
        ServiceTarget,
        "metrics",
    ),
    ToolSpec(
        "list_pods",
        "List the service's pods with phase, readiness, restart counts, waiting reasons (CrashLoopBackOff...) "
        "and last termination reason (OOMKilled, Error...).",
        ServiceTarget,
        "pods",
    ),
    ToolSpec(
        "get_pod_logs",
        "Tail of one pod's logs plus the lines that look like errors. Use previous=true for a container that restarted.",
        PodTarget,
        "logs",
    ),
    ToolSpec(
        "get_warning_events",
        "Recent Kubernetes Warning events in a namespace (probe failures, OOM, scheduling, image pulls).",
        EventsTarget,
        "events",
    ),
    ToolSpec(
        "get_deployment_status",
        "Deployment replicas, images, conditions and when the last rollout started. Use it to check whether a recent deploy lines up with the incident.",
        ServiceTarget,
        "deployment",
    ),
    ToolSpec(
        "run_promql",
        "Run one custom read-only PromQL instant query when the standard metrics are not enough.",
        PromQLQuery,
        "query",
    ),
)


def build_handlers(registry: IntegrationRegistry) -> dict[str, Handler]:
    m, c = registry.metrics, registry.cluster
    return {
        "get_service_metrics": lambda service, namespace: m.service_metrics(service, namespace),
        "list_pods": lambda service, namespace: c.list_pods(service, namespace),
        "get_pod_logs": lambda pod, namespace, previous=False: c.pod_logs(pod, namespace, previous),
        "get_warning_events": lambda namespace, service=None: c.warning_events(namespace, service),
        "get_deployment_status": lambda service, namespace: c.deployment_status(service, namespace),
        "run_promql": lambda query: m.query(query),
    }


def build_langchain_tools() -> list[StructuredTool]:
    async def _never_called(**_):  # execution happens in the graph's tools node
        raise RuntimeError("tools are executed by the graph, not LangChain")

    return [
        StructuredTool.from_function(
            coroutine=_never_called,
            name=spec.name,
            description=spec.description,
            args_schema=spec.args_schema,
        )
        for spec in SPECS
    ]


SPEC_BY_NAME = {s.name: s for s in SPECS}
