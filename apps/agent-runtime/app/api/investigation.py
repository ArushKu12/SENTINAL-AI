from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.investigator import InvestigationResult

router = APIRouter()


class InvestigationRequest(BaseModel):
    incident_id: str = Field(min_length=1, max_length=100)
    incident_context: dict[str, Any]


@router.post("/investigate", response_model=InvestigationResult)
async def investigate_incident(body: InvestigationRequest, request: Request) -> InvestigationResult:
    investigator = request.app.state.investigator
    return await investigator.investigate(body.incident_id, body.incident_context)


@router.get("/integrations")
async def integrations(request: Request):
    registry = request.app.state.investigator.registry
    return {
        "mode": request.app.state.investigator.settings.integrations_mode,
        "providers": registry.describe(),
        "remediation_enabled": request.app.state.investigator.settings.remediation_enabled,
        "supported_actions": registry.supported_actions(request.app.state.investigator.settings),
        "health": await registry.health(),
    }
