import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.agent.llm import build_llm
from app.actions.runner import ActionRunner, Verifier
from app.api.actions import router as actions_router
from app.api.health import router as health_router
from app.api.investigation import router as investigation_router
from app.config import settings
from app.integrations.registry import IntegrationRegistry
from app.investigator import Investigator

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    registry = IntegrationRegistry.from_settings(settings)
    app.state.investigator = Investigator(registry, build_llm(settings), settings)
    app.state.action_runner = ActionRunner(registry, settings)
    app.state.verifier = Verifier(registry)
    logging.getLogger(__name__).info("integrations: %s (mode=%s)", registry.describe(), settings.integrations_mode)
    yield
    await registry.aclose()


app = FastAPI(title=settings.app_name, version="0.3.0", lifespan=lifespan)

app.include_router(health_router, prefix="/api/v1")
app.include_router(investigation_router, prefix="/api/v1")
app.include_router(actions_router, prefix="/api/v1")


@app.get("/")
async def root():
    return {"service": settings.app_name, "status": "running"}
