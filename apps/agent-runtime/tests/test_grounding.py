from app.agent.schemas import Hypothesis, RCAReport, RootCause, ground_report
from app.evidence import Evidence


def ev(id, kind, signal, synthetic=False):
    return Evidence(id=id, tool="t", source="test", kind=kind, signal=signal, summary=id, synthetic=synthetic)


def report(rc_ids, confidence=0.95, status="identified", hyp_ids=()):
    return RCAReport(
        status=status,
        summary="s",
        impact="i",
        root_cause=RootCause(statement="x", category="resource_exhaustion", confidence=confidence, supporting_evidence=list(rc_ids)),
        hypotheses=[Hypothesis(statement="h", likelihood=0.9, supporting_evidence=list(hyp_ids))],
    )


def test_unknown_citations_removed():
    out, v = ground_report(report(["E1", "E2", "E99"], hyp_ids=["E1"]), [ev("E1", "metrics", "anomalous"), ev("E2", "logs", "anomalous")])
    assert out.root_cause.supporting_evidence == ["E1", "E2"]
    assert any("E99" in w for w in v.warnings)
    assert out.root_cause.confidence == 0.95
    assert out.status == "identified"


def test_single_source_capped():
    out, v = ground_report(report(["E1"], hyp_ids=["E1"]), [ev("E1", "metrics", "anomalous")])
    assert out.root_cause.confidence == 0.7
    assert v.confidence_capped


def test_no_anomalous_support_capped_and_downgraded():
    out, _ = ground_report(report(["E1", "E2"], hyp_ids=["E1"]), [ev("E1", "metrics", "normal"), ev("E2", "pods", "normal")])
    assert out.root_cause.confidence == 0.3
    assert out.status == "probable"


def test_no_valid_citations_inconclusive():
    out, _ = ground_report(report(["E7"]), [ev("E1", "metrics", "anomalous")])
    assert out.status == "inconclusive"
    assert out.root_cause.supporting_evidence == []
    assert out.hypotheses[0].likelihood == 0.2


def test_synthetic_flagged():
    _, v = ground_report(report(["E1"]), [ev("E1", "metrics", "anomalous", synthetic=True)])
    assert v.evidence_is_synthetic
