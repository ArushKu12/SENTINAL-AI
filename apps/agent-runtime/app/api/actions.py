from fastapi import APIRouter, Request

from app.actions.catalog import CATALOG, ActionRequest, ActionResult
from app.actions.runner import VerificationRequest, VerificationResult

router = APIRouter()


@router.get("/actions/catalog")
async def catalog(request: Request):
    inv = request.app.state.investigator
    supported = set(inv.registry.supported_actions(inv.settings))
    return {
        "remediation_enabled": inv.settings.remediation_enabled,
        "executor": inv.registry.describe()["executor"],
        "actions": [{**d.model_dump(), "available": d.type in supported} for d in CATALOG.values()],
    }


@router.post("/actions/execute", response_model=ActionResult)
async def execute(body: ActionRequest, request: Request) -> ActionResult:
    return await request.app.state.action_runner.execute(body)


@router.post("/verify", response_model=VerificationResult)
async def verify(body: VerificationRequest, request: Request) -> VerificationResult:
    return await request.app.state.verifier.verify(body)
