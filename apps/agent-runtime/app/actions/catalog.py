"""The closed set of remediation actions SENTINEL knows how to perform.

Nothing outside this catalog can ever be executed: the model proposes actions
by catalog name, the control plane's policy engine approves them by catalog
name, and executors implement them by catalog name. A free-form "run this
command" action deliberately does not exist.
"""

from typing import Literal

from pydantic import BaseModel

ActionType = Literal["restart_workload", "scale_workload", "rollback_workload", "delete_pod"]
Risk = Literal["low", "medium", "high"]


class ActionDefinition(BaseModel):
    type: ActionType
    title: str
    description: str
    default_risk: Risk
    reversible: bool
    params: dict[str, str] = {}


CATALOG: dict[str, ActionDefinition] = {
    "restart_workload": ActionDefinition(
        type="restart_workload",
        title="Restart workload",
        description="Rolling restart of the service (k8s rollout restart / docker restart). Clears in-memory state such as leaked connections.",
        default_risk="low",
        reversible=True,
    ),
    "scale_workload": ActionDefinition(
        type="scale_workload",
        title="Scale workload",
        description="Set the service's replica count. Use for capacity problems.",
        default_risk="medium",
        reversible=True,
        params={"replicas": "integer, target replica count"},
    ),
    "rollback_workload": ActionDefinition(
        type="rollback_workload",
        title="Roll back deployment",
        description="Revert the deployment to its previous revision. Use when a recent rollout caused the incident.",
        default_risk="medium",
        reversible=True,
    ),
    "delete_pod": ActionDefinition(
        type="delete_pod",
        title="Delete pod",
        description="Delete one unhealthy pod so its controller recreates it.",
        default_risk="low",
        reversible=False,
        params={"pod": "exact pod name from evidence"},
    ),
}


class ActionRequest(BaseModel):
    action_id: str
    action: ActionType
    target_service: str
    target_namespace: str = "default"
    replicas: int | None = None
    pod: str | None = None
    dry_run: bool = False


class ActionResult(BaseModel):
    action_id: str
    status: Literal["succeeded", "failed", "rejected"]
    message: str
    executor: str
    details: dict = {}
    duration_ms: int = 0
