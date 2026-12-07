"""Executes approved actions and verifies recovery.

The runtime is the last line of defence, not the decision maker: the control
plane's policy engine decides *whether* an action may run. The runtime still
refuses anything that is disabled, not allowlisted, or unsupported, enforces a
timeout, and answers repeated requests for the same action id from a cache so
a retried HTTP call never executes an action twice.
"""

import asyncio
import logging
import time
from collections import OrderedDict
from typing import Any, Literal

from pydantic import BaseModel

from app.actions.catalog import ActionRequest, ActionResult
from app.config import Settings
from app.evidence import Evidence, error_evidence
from app.integrations.registry import IntegrationRegistry

log = logging.getLogger(__name__)


class ActionRunner:
    def __init__(self, registry: IntegrationRegistry, settings: Settings, cache_size: int = 500):
        self.registry = registry
        self.settings = settings
        self._done: OrderedDict[str, ActionResult] = OrderedDict()
        self._cache_size = cache_size
        self._locks: dict[str, asyncio.Lock] = {}

    def _reject(self, req: ActionRequest, message: str) -> ActionResult:
        return ActionResult(action_id=req.action_id, status="rejected", message=message, executor=self.registry.describe()["executor"])

    async def execute(self, req: ActionRequest) -> ActionResult:
        lock = self._locks.setdefault(req.action_id, asyncio.Lock())
        async with lock:  # same id arriving twice concurrently waits for the first
            if req.action_id in self._done:
                return self._done[req.action_id]
            result = await self._execute(req)
            if result.status != "rejected":
                self._done[req.action_id] = result
                while len(self._done) > self._cache_size:
                    self._done.popitem(last=False)
            return result

    async def _execute(self, req: ActionRequest) -> ActionResult:
        s, executor = self.settings, self.registry.executor
        if not s.remediation_enabled:
            return self._reject(req, "remediation is disabled on this runtime (REMEDIATION_ENABLED=false)")
        if req.action not in s.remediation_allowed_actions:
            return self._reject(req, f"{req.action} is not in REMEDIATION_ALLOWED_ACTIONS")
        if executor is None or req.action not in executor.supported:
            return self._reject(req, f"{req.action} is not supported by the configured executor")

        params: dict[str, Any] = {k: v for k, v in {"replicas": req.replicas, "pod": req.pod}.items() if v is not None}
        if req.dry_run:
            return ActionResult(
                action_id=req.action_id, status="succeeded", executor=executor.name,
                message=f"dry run: would {req.action} {req.target_service}", details={"dry_run": True, **params},
            )

        started = time.monotonic()
        try:
            details = await asyncio.wait_for(
                executor.execute(req.action, req.target_service, req.target_namespace, params),
                timeout=s.remediation_timeout_seconds,
            )
            status, message = "succeeded", f"{req.action} on {req.target_service} completed"
        except asyncio.TimeoutError:
            status, message, details = "failed", f"timed out after {s.remediation_timeout_seconds}s", {}
        except Exception as exc:
            log.warning("action %s failed: %s", req.action_id, exc)
            status, message, details = "failed", f"{type(exc).__name__}: {exc}"[:500], {}
        log.info("action %s %s -> %s", req.action_id, req.action, status)
        return ActionResult(
            action_id=req.action_id, status=status, message=message, executor=executor.name,
            details=details, duration_ms=int((time.monotonic() - started) * 1000),
        )


class VerificationRequest(BaseModel):
    incident_id: str
    service: str
    namespace: str = "default"


class VerificationResult(BaseModel):
    incident_id: str
    status: Literal["recovered", "not_recovered", "inconclusive"]
    summary: str
    evidence: list[Evidence]


class Verifier:
    """Deterministic recovery check: no LLM. Re-collects the golden signals and
    pod state and applies the same thresholds the investigation used."""

    def __init__(self, registry: IntegrationRegistry):
        self.registry = registry

    async def _safe(self, coro, tool: str, source: str, kind: str, target: dict) -> Evidence:
        try:
            return await coro
        except Exception as exc:
            return error_evidence(tool, source, kind, target, exc)

    async def verify(self, req: VerificationRequest) -> VerificationResult:
        target = {"service": req.service, "namespace": req.namespace}
        metrics, pods = await asyncio.gather(
            self._safe(self.registry.metrics.service_metrics(req.service, req.namespace), "get_service_metrics", self.registry.metrics.name, "metrics", target),
            self._safe(self.registry.cluster.list_pods(req.service, req.namespace), "list_pods", self.registry.cluster.name, "pods", target),
        )
        evidence = [e.model_copy(update={"id": f"V{i}"}) for i, e in enumerate((metrics, pods), start=1)]
        signals = {e.kind: e.signal for e in evidence}

        if "anomalous" in signals.values():
            status = "not_recovered"
            summary = "Still anomalous: " + "; ".join(e.summary for e in evidence if e.signal == "anomalous")
        elif signals.get("metrics") == "normal" and signals.get("pods") in ("normal", "unknown"):
            # Metrics are the user-facing truth; pods may legitimately be invisible (e.g. no cluster access).
            status, summary = "recovered", "Golden signals back within thresholds" + (
                " and workload healthy" if signals.get("pods") == "normal" else ""
            )
        else:
            status = "inconclusive"
            summary = "Not enough signal to confirm recovery: " + "; ".join(f"{e.kind}={e.signal}" for e in evidence)
        return VerificationResult(incident_id=req.incident_id, status=status, summary=summary, evidence=evidence)
