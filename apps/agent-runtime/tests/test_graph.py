from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from app.agent.schemas import RCAReport, RootCause
from app.config import Settings
from app.integrations.registry import IntegrationRegistry
from app.investigator import Investigator
from tests.fakes import FakeLLM, call

SETTINGS = Settings(_env_file=None, integrations_mode="mock")
CTX = {"service": "payments-api", "namespace": "prod", "title": "High 5xx rate"}


def scripted_turns():
    return [
        AIMessage(
            content="",
            tool_calls=[
                call("get_service_metrics", {"service": "payments-api", "namespace": "prod"}, "c1"),
                call("list_pods", {"service": "payments-api", "namespace": "prod"}, "c2"),
            ],
        ),
        AIMessage(
            content="",
            tool_calls=[
                # duplicate of c1 -> must not create new evidence
                call("get_service_metrics", {"service": "payments-api", "namespace": "prod"}, "c3"),
                call("get_pod_logs", {"pod": "payments-api-9a1f3", "namespace": "prod", "previous": True}, "c4"),
                call("delete_pod", {"pod": "x"}, "c5"),  # not a tool
                call("list_pods", {"service": "BAD NAME", "namespace": "prod"}, "c6"),  # invalid target
            ],
        ),
        AIMessage(content="DB pool exhaustion: E1 errors, E3 logs."),
    ]


def rca(_prompt):
    return RCAReport(
        status="identified",
        summary="Payments API returns 5xx because its DB connection pool is exhausted.",
        impact="34% of payment requests fail.",
        root_cause=RootCause(
            statement="Database connection pool exhaustion",
            category="resource_exhaustion",
            confidence=0.9,
            supporting_evidence=["E1", "E3", "E42"],
        ),
    )


async def test_full_investigation_with_mock_integrations():
    llm = FakeLLM(scripted_turns(), rca)
    inv = Investigator(IntegrationRegistry.from_settings(SETTINGS), llm, SETTINGS)
    result = await inv.investigate("inc-1", CTX)

    assert [e.id for e in result.evidence] == ["E1", "E2", "E3"]
    assert [e.tool for e in result.evidence] == ["get_service_metrics", "list_pods", "get_pod_logs"]
    # rejected calls (unknown tool, bad target) still consume budget, so loops cannot spin forever
    assert result.stats.tool_calls == 5
    assert result.stats.iterations == 3
    assert result.stats.integrations == {"metrics": "mock", "cluster": "mock", "executor": "mock"}

    # The incident context reached the model as the first human message.
    assert "payments-api" in llm.seen[0][1].content

    # Duplicate, unknown tool and invalid target all answered without new evidence.
    tool_replies = {m.tool_call_id: m.content for m in llm.seen[2] if getattr(m, "tool_call_id", None)}
    assert "already have this as evidence E1" in tool_replies["c3"]
    assert "Unknown tool" in tool_replies["c5"]
    assert "Rejected arguments" in tool_replies["c6"]

    # Analysis saw rendered evidence; report grounded.
    assert "[evidence E3" in llm.structured.prompts[0]
    assert result.report.root_cause.supporting_evidence == ["E1", "E3"]
    assert result.validation.evidence_is_synthetic
    assert any("E42" in w for w in result.validation.warnings)


async def test_iteration_limit_forces_analysis():
    loop = [
        AIMessage(content="", tool_calls=[call("run_promql", {"query": f"up{{i='{i}'}}"}, f"c{i}")])
        for i in range(20)
    ]
    s = Settings(_env_file=None, integrations_mode="mock", max_agent_iterations=3)
    inv = Investigator(IntegrationRegistry.from_settings(s), FakeLLM(loop, rca), s)
    result = await inv.investigate("inc-2", CTX)
    assert result.stats.iterations == 3


async def test_structured_failure_falls_back():
    def broken(_):
        raise ValueError("model returned invalid JSON")

    inv = Investigator(IntegrationRegistry.from_settings(SETTINGS), FakeLLM(scripted_turns(), broken), SETTINGS)
    result = await inv.investigate("inc-3", CTX)
    assert result.validation.fallback_used
    assert result.report.status == "inconclusive"
    assert all(h.supporting_evidence for h in result.report.hypotheses)


def test_http_api():
    from app.main import app

    with TestClient(app) as client:
        app.state.investigator = Investigator(
            IntegrationRegistry.from_settings(SETTINGS), FakeLLM(scripted_turns(), rca), SETTINGS
        )
        assert client.get("/api/v1/health").json()["status"] == "ok"
        r = client.post("/api/v1/investigate", json={"incident_id": "inc-9", "incident_context": CTX})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["report"]["root_cause"]["category"] == "resource_exhaustion"
        assert len(body["evidence"]) == 3
        integ = client.get("/api/v1/integrations").json()
        assert integ["providers"] == {"metrics": "mock", "cluster": "mock", "executor": "mock"}
