"""Runs one investigation end to end and packages the result."""

import time
from typing import Any

from pydantic import BaseModel

from app.agent.graph import build_graph
from app.agent.nodes import incident_message
from app.agent.schemas import RCAReport, ReportValidation
from app.config import Settings
from app.evidence import Evidence
from app.integrations.registry import IntegrationRegistry


class InvestigationStats(BaseModel):
    iterations: int
    tool_calls: int
    evidence_count: int
    duration_ms: int
    model: str
    integrations: dict[str, str]


class InvestigationResult(BaseModel):
    incident_id: str
    report: RCAReport
    validation: ReportValidation
    evidence: list[Evidence]
    stats: InvestigationStats


class Investigator:
    def __init__(self, registry: IntegrationRegistry, llm: Any, settings: Settings):
        self.registry = registry
        self.settings = settings
        self.model_name = getattr(llm, "model", settings.ollama_model)
        self.graph = build_graph(
            registry,
            llm,
            max_iterations=settings.max_agent_iterations,
            max_tool_calls=settings.max_tool_calls,
            supported_actions=set(registry.supported_actions(settings)),
        )

    async def investigate(self, incident_id: str, context: dict[str, Any]) -> InvestigationResult:
        started = time.monotonic()
        state = {
            "incident_id": incident_id,
            "incident_context": context,
            "messages": [incident_message(incident_id, context)],
            "evidence": [],
            "call_index": {},
            "iteration": 0,
            "tool_calls": 0,
            "report": None,
            "validation": None,
        }
        # Each agent turn is 2 graph steps (agent + tools), plus analysis and slack.
        limit = self.settings.max_agent_iterations * 2 + 4
        out = await self.graph.ainvoke(state, config={"recursion_limit": limit})

        return InvestigationResult(
            incident_id=incident_id,
            report=RCAReport.model_validate(out["report"]),
            validation=ReportValidation.model_validate(out["validation"]),
            evidence=out["evidence"],
            stats=InvestigationStats(
                iterations=out["iteration"],
                tool_calls=out["tool_calls"],
                evidence_count=len(out["evidence"]),
                duration_ms=int((time.monotonic() - started) * 1000),
                model=str(self.model_name),
                integrations=self.registry.describe(),
            ),
        )
