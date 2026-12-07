"""Provider interfaces.

The agent never talks to Prometheus or Kubernetes directly. It talks to two
narrow, read-only capability interfaces. Each adapter (live or mock) implements
one of them, and the registry decides which implementation backs each
capability. Adding Loki/Datadog/CloudWatch later means adding an adapter, not
touching the agent.
"""

import re
from typing import Any, Protocol, runtime_checkable

from app.evidence import Evidence

# RFC 1123 label/subdomain: what k8s allows for names and namespaces. Validating
# against it also stops PromQL / label-selector injection via tool arguments.
_K8S_NAME = re.compile(r"^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$")


class InvalidTarget(ValueError):
    pass


def validate_name(value: str, field: str) -> str:
    if not isinstance(value, str) or not _K8S_NAME.match(value):
        raise InvalidTarget(f"invalid {field}: {value!r}")
    return value


@runtime_checkable
class MetricsProvider(Protocol):
    name: str

    async def service_metrics(self, service: str, namespace: str) -> Evidence: ...

    async def query(self, promql: str) -> Evidence: ...

    async def health(self) -> dict[str, Any]: ...


@runtime_checkable
class ClusterProvider(Protocol):
    name: str

    async def list_pods(self, service: str, namespace: str) -> Evidence: ...

    async def pod_logs(self, pod: str, namespace: str, previous: bool = False) -> Evidence: ...

    async def warning_events(self, namespace: str, service: str | None = None) -> Evidence: ...

    async def deployment_status(self, service: str, namespace: str) -> Evidence: ...

    async def health(self) -> dict[str, Any]: ...


@runtime_checkable
class ActionExecutor(Protocol):
    """Write capability. Kept separate from the read-only providers so that a
    deployment can investigate without ever holding write credentials."""

    name: str
    supported: frozenset[str]

    async def execute(self, action: str, service: str, namespace: str, params: dict) -> dict: ...
