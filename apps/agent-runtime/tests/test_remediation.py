from types import SimpleNamespace as NS

import pytest

from app.actions.catalog import ActionRequest
from app.actions.runner import ActionRunner, VerificationRequest, Verifier
from app.agent.schemas import RCAReport, RemediationProposal, RootCause, ground_report
from app.config import Settings
from app.evidence import Evidence
from app.integrations.docker import DockerActionExecutor, DockerClusterProvider
from app.integrations.mock import WORLD
from app.integrations.registry import IntegrationRegistry


@pytest.fixture(autouse=True)
def reset_world():
    WORLD.reset()
    yield
    WORLD.reset()


def settings(**kw):
    return Settings(_env_file=None, integrations_mode="mock", **kw)


# -- proposal grounding ------------------------------------------------------

def ev(id, kind, signal, service="api", namespace="prod", data=None):
    return Evidence(id=id, tool="t", source="test", kind=kind, signal=signal, summary=id,
                    target={"service": service, "namespace": namespace}, data=data)


def proposal(**kw):
    base = dict(action="restart_workload", target_service="api", target_namespace="prod",
                rationale="r", expected_effect="e", risk="low", supporting_evidence=["E1"])
    return RemediationProposal(**{**base, **kw})


def report(*proposals):
    return RCAReport(
        status="probable", summary="s", impact="i",
        root_cause=RootCause(statement="x", category="resource_exhaustion", confidence=0.6, supporting_evidence=["E1", "E2"]),
        proposed_remediations=list(proposals),
    )


EVIDENCE = [ev("E1", "metrics", "anomalous"), ev("E2", "pods", "anomalous", data={"pods": [{"name": "api-7d9f8"}]}), ev("E3", "deployment", "normal")]


def test_valid_proposal_kept():
    out, _ = ground_report(report(proposal()), EVIDENCE, supported_actions={"restart_workload"}, incident_target=("api", "prod"))
    assert [p.action for p in out.proposed_remediations] == ["restart_workload"]


@pytest.mark.parametrize(
    "kw, reason",
    [
        ({"action": "rollback_workload"}, "not supported"),
        ({"target_service": "billing"}, "never investigated"),
        ({"supporting_evidence": ["E3"]}, "no anomalous"),
        ({"supporting_evidence": ["E99"]}, "no anomalous"),
    ],
)
def test_unsafe_proposals_dropped(kw, reason):
    # No incident_target: inheritance from the root cause is not possible here.
    out, v = ground_report(report(proposal(**kw)), EVIDENCE, supported_actions={"restart_workload"})
    assert out.proposed_remediations == []
    assert any(reason in w for w in v.warnings)


def test_uncited_proposal_inherits_grounded_root_cause_evidence():
    out, v = ground_report(report(proposal(supporting_evidence=[])), EVIDENCE,
                           supported_actions={"restart_workload"}, incident_target=("api", "prod"))
    assert out.proposed_remediations[0].supporting_evidence == ["E1", "E2"]
    assert any("inherited" in w for w in v.warnings)


def test_no_inheritance_when_root_cause_is_not_anomalous():
    r = report(proposal(supporting_evidence=[]))
    r.root_cause.supporting_evidence = ["E3"]
    out, _ = ground_report(r, EVIDENCE, supported_actions={"restart_workload"}, incident_target=("api", "prod"))
    assert out.proposed_remediations == []


def test_delete_pod_must_name_seen_pod():
    sup = {"delete_pod"}
    ok, _ = ground_report(report(proposal(action="delete_pod", pod="api-7d9f8")), EVIDENCE, supported_actions=sup)
    bad, _ = ground_report(report(proposal(action="delete_pod", pod="api-zzzzz")), EVIDENCE, supported_actions=sup)
    assert len(ok.proposed_remediations) == 1 and bad.proposed_remediations == []


def test_proposals_capped_at_two():
    out, _ = ground_report(report(proposal(), proposal(), proposal()), EVIDENCE, supported_actions={"restart_workload"})
    assert len(out.proposed_remediations) == 2


# -- action runner -----------------------------------------------------------

def req(action="restart_workload", id="a1", **kw):
    return ActionRequest(action_id=id, action=action, target_service="payments-api", target_namespace="prod", **kw)


async def test_runner_refuses_when_disabled():
    s = settings()
    r = await ActionRunner(IntegrationRegistry.from_settings(s), s).execute(req())
    assert r.status == "rejected" and "disabled" in r.message
    assert not WORLD.is_healthy("payments-api")


async def test_runner_refuses_non_allowlisted():
    s = settings(remediation_enabled=True, remediation_allowed_actions=["scale_workload"])
    r = await ActionRunner(IntegrationRegistry.from_settings(s), s).execute(req())
    assert r.status == "rejected" and "ALLOWED" in r.message


async def test_runner_executes_once_per_action_id():
    s = settings(remediation_enabled=True)
    registry = IntegrationRegistry.from_settings(s)
    calls = []
    real = registry.executor.execute

    async def counting(*a, **k):
        calls.append(a)
        return await real(*a, **k)

    registry.executor.execute = counting
    runner = ActionRunner(registry, s)
    first = await runner.execute(req())
    second = await runner.execute(req())
    assert first.status == second.status == "succeeded"
    assert len(calls) == 1


async def test_runner_timeout():
    s = settings(remediation_enabled=True, remediation_timeout_seconds=0.05)
    registry = IntegrationRegistry.from_settings(s)

    async def slow(*a, **k):
        import asyncio
        await asyncio.sleep(1)

    registry.executor.execute = slow
    r = await ActionRunner(registry, s).execute(req())
    assert r.status == "failed" and "timed out" in r.message


# -- verification ------------------------------------------------------------

async def test_verify_before_and_after_remediation():
    s = settings(remediation_enabled=True)
    registry = IntegrationRegistry.from_settings(s)
    verifier = Verifier(registry)
    vr = VerificationRequest(incident_id="i", service="payments-api", namespace="prod")

    assert (await verifier.verify(vr)).status == "not_recovered"
    await ActionRunner(registry, s).execute(req())
    after = await verifier.verify(vr)
    assert after.status == "recovered"
    assert [e.id for e in after.evidence] == ["V1", "V2"]


# -- docker adapter ----------------------------------------------------------

class FakeContainer:
    def __init__(self, name, status="running", restarts=0, health=None, oom=False):
        self.name = name
        self.attrs = {
            "State": {"Status": status, "ExitCode": 0 if status == "running" else 1, "OOMKilled": oom,
                      "Health": {"Status": health} if health else None, "StartedAt": "2026-12-05T10:00:00.123456789Z"},
            "RestartCount": restarts,
            "Config": {"Image": "demo/payments:1.0"},
            "Created": "2026-12-01T10:00:00.000000000Z",
        }
        self.restarted = False

    def restart(self, timeout=10):
        self.restarted = True

    def logs(self, tail, timestamps):
        return b"2026 INFO ok\n2026 ERROR pool exhausted\n"


class FakeDocker:
    def __init__(self, by_label):
        self.by_label = by_label
        self.containers = self

    def list(self, all, filters):
        return self.by_label.get(filters.get("label"), [])

    def get(self, name):
        return next(c for cs in self.by_label.values() for c in cs if c.name == name)


async def test_docker_unhealthy_container_is_anomalous_and_restart_works():
    c = FakeContainer("demo-payments-api-1", health="unhealthy")
    fake = FakeDocker({"com.docker.compose.service=payments-api": [c]})
    p = DockerClusterProvider(client_factory=lambda: fake)
    ev = await p.list_pods("payments-api", "demo")
    assert ev.signal == "anomalous" and "unhealthy" in ev.summary
    logs = await p.pod_logs("demo-payments-api-1", "demo")
    assert logs.data["error_lines"] == ["2026 ERROR pool exhausted"]
    out = await DockerActionExecutor(p).execute("restart_workload", "payments-api", "demo", {})
    assert c.restarted and out == {"restarted": ["demo-payments-api-1"]}


async def test_docker_executor_rejects_unsupported():
    p = DockerClusterProvider(client_factory=lambda: FakeDocker({}))
    with pytest.raises(ValueError):
        await DockerActionExecutor(p).execute("scale_workload", "api", "demo", {"replicas": 3})
