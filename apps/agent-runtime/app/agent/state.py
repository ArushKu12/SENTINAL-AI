import operator
from typing import Annotated, Any, TypedDict

from langgraph.graph.message import add_messages

from app.evidence import Evidence


def merge_dicts(a: dict, b: dict) -> dict:
    return {**a, **b}


class AgentState(TypedDict):
    incident_id: str
    incident_context: dict[str, Any]

    messages: Annotated[list, add_messages]

    # Append-only evidence store. Reducers let parallel tool results merge safely.
    evidence: Annotated[list[Evidence], operator.add]
    # "tool(args)" -> evidence id, used to short-circuit repeated identical calls.
    call_index: Annotated[dict[str, str], merge_dicts]

    iteration: int
    tool_calls: int

    report: dict[str, Any] | None
    validation: dict[str, Any] | None
