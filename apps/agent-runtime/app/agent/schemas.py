"""Structured RCA output and the validator that grounds it in evidence."""

import json

from typing import Literal

from pydantic import BaseModel, Field

from app.evidence import Evidence

RootCauseCategory = Literal[
    "deployment",
    "configuration",
    "resource_exhaustion",
    "dependency_failure",
    "capacity",
    "code_defect",
    "infrastructure",
    "unknown",
]


class RootCause(BaseModel):
    statement: str = Field(description="One or two sentences naming the most likely cause")
    category: RootCauseCategory
    confidence: float = Field(ge=0, le=1)
    supporting_evidence: list[str] = Field(description="Evidence ids, e.g. ['E1','E3']")


class Hypothesis(BaseModel):
    statement: str
    likelihood: float = Field(ge=0, le=1)
    supporting_evidence: list[str] = Field(default_factory=list)
    contradicting_evidence: list[str] = Field(default_factory=list)


class RecommendedAction(BaseModel):
    action: str
    rationale: str
    kind: Literal["investigate", "mitigate", "remediate", "prevent"]
    risk: Literal["low", "medium", "high"]
    requires_human_approval: bool = True


class RemediationProposal(BaseModel):
    """An executable action, by catalog name. Executed only if policy allows."""

    action: Literal["restart_workload", "scale_workload", "rollback_workload", "delete_pod"]
    target_service: str
    target_namespace: str
    replicas: int | None = Field(None, description="Only for scale_workload")
    pod: str | None = Field(None, description="Only for delete_pod: exact pod name seen in evidence")
    rationale: str
    expected_effect: str = Field(description="What should change in the metrics or pods if this works")
    risk: Literal["low", "medium", "high"]
    supporting_evidence: list[str] = Field(default_factory=list)


class RCAReport(BaseModel):
    """What the LLM must return. Validated by Pydantic, then by `ground_report`."""

    status: Literal["identified", "probable", "inconclusive"]
    summary: str = Field(description="2-4 sentence plain-language summary of what is happening")
    impact: str = Field(description="Who or what is affected, based only on evidence")
    root_cause: RootCause | None = Field(None, description="Null when status is inconclusive")
    hypotheses: list[Hypothesis] = Field(default_factory=list, description="Alternatives considered, including ones ruled out")
    recommended_actions: list[RecommendedAction] = Field(default_factory=list)
    open_questions: list[str] = Field(default_factory=list, description="What evidence is missing to be more certain")
    proposed_remediations: list[RemediationProposal] = Field(
        default_factory=list, description="At most 2 executable actions from the catalog, best first; empty if none fits"
    )


class ReportValidation(BaseModel):
    warnings: list[str] = Field(default_factory=list)
    confidence_capped: bool = False
    evidence_is_synthetic: bool = False
    fallback_used: bool = False


# Confidence ceilings. A model's self-reported confidence is not calibrated, so
# we bound it by what the evidence can actually support.
CAP_NO_ANOMALOUS_SUPPORT = 0.3
CAP_SINGLE_SOURCE = 0.7
CAP_HYPOTHESIS_UNSUPPORTED = 0.2


MAX_PROPOSALS = 2


def ground_report(
    report: RCAReport,
    evidence: list[Evidence],
    *,
    supported_actions: set[str] | None = None,
    incident_target: tuple[str, str] | None = None,
) -> tuple[RCAReport, ReportValidation]:
    """Check every citation against collected evidence and cap confidence.

    - Unknown evidence ids are removed (the model cannot cite what was never observed).
    - Root cause with no anomalous supporting evidence: confidence <= 0.3.
    - Root cause supported by a single evidence kind: confidence <= 0.7.
    - Hypotheses without support: likelihood <= 0.2.
    - Root cause with no valid citations at all: downgraded to inconclusive.
    """
    v = ReportValidation()
    by_id = {e.id: e for e in evidence}
    v.evidence_is_synthetic = bool(evidence) and any(e.synthetic for e in evidence)
    if v.evidence_is_synthetic:
        v.warnings.append("Some or all evidence is SYNTHETIC (mock integrations). Do not act on this report.")

    def keep_known(ids: list[str], where: str) -> list[str]:
        known = [i for i in dict.fromkeys(ids) if i in by_id]
        dropped = [i for i in ids if i not in by_id]
        if dropped:
            v.warnings.append(f"{where}: removed citations to unknown evidence {sorted(set(dropped))}")
        return known

    report = report.model_copy(deep=True)

    for idx, h in enumerate(report.hypotheses):
        h.supporting_evidence = keep_known(h.supporting_evidence, f"hypothesis[{idx}]")
        h.contradicting_evidence = keep_known(h.contradicting_evidence, f"hypothesis[{idx}]")
        if not h.supporting_evidence and h.likelihood > CAP_HYPOTHESIS_UNSUPPORTED:
            h.likelihood = CAP_HYPOTHESIS_UNSUPPORTED
            v.confidence_capped = True

    rc = report.root_cause
    if rc is not None:
        rc.supporting_evidence = keep_known(rc.supporting_evidence, "root_cause")
        cited = [by_id[i] for i in rc.supporting_evidence]
        if not cited:
            v.warnings.append("root_cause cited no valid evidence; downgraded to inconclusive")
            report.status = "inconclusive"
            rc.confidence = min(rc.confidence, CAP_HYPOTHESIS_UNSUPPORTED)
            v.confidence_capped = True
        else:
            cap = 1.0
            if not any(e.signal == "anomalous" for e in cited):
                cap = CAP_NO_ANOMALOUS_SUPPORT
                v.warnings.append("root_cause is not supported by any anomalous evidence")
            elif len({e.kind for e in cited}) < 2:
                cap = CAP_SINGLE_SOURCE
                v.warnings.append("root_cause is supported by only one kind of evidence")
            if rc.confidence > cap:
                rc.confidence = cap
                v.confidence_capped = True
        if report.status == "identified" and rc.confidence < 0.7:
            report.status = "probable"
    elif report.status != "inconclusive":
        v.warnings.append("status claimed a root cause but none was given; set to inconclusive")
        report.status = "inconclusive"

    for a in report.recommended_actions:
        # Read-only agent: anything that changes the system needs a human.
        if a.kind in ("mitigate", "remediate"):
            a.requires_human_approval = True

    report.proposed_remediations = _ground_proposals(
        report, evidence, by_id, v, supported_actions or set(), incident_target, keep_known
    )
    return report, v


def _ground_proposals(report, evidence, by_id, v, supported, incident_target, keep_known):
    """A proposal survives only if it is executable here, aimed at a workload
    the investigation actually looked at, and backed by anomalous evidence."""
    targets = {(e.target.get("service"), e.target.get("namespace")) for e in evidence if e.target.get("service")}
    if incident_target:
        targets.add(incident_target)
    seen_pods = {json.dumps(e.data, default=str) for e in evidence if e.kind == "pods"}
    rc_anomalous = (
        [i for i in report.root_cause.supporting_evidence if by_id[i].signal == "anomalous"]
        if report.root_cause is not None and report.status != "inconclusive"
        else []
    )
    kept = []
    for idx, p in enumerate(report.proposed_remediations):
        where = f"proposed_remediations[{idx}]"
        if p.action not in supported:
            v.warnings.append(f"{where}: {p.action} is not supported or not allowed by this runtime; dropped")
            continue
        if (p.target_service, p.target_namespace) not in targets:
            v.warnings.append(f"{where}: target {p.target_service}/{p.target_namespace} was never investigated; dropped")
            continue
        p.supporting_evidence = keep_known(p.supporting_evidence, where)
        if not any(by_id[i].signal == "anomalous" for i in p.supporting_evidence):
            # Small models often justify an action by the root cause without
            # repeating its citations. Inherit them, but only when the root
            # cause itself is grounded in anomalous evidence and the action
            # targets the incident's own workload.
            if rc_anomalous and (p.target_service, p.target_namespace) == incident_target:
                p.supporting_evidence = list(dict.fromkeys(p.supporting_evidence + rc_anomalous))
                v.warnings.append(f"{where}: cited no anomalous evidence; inherited the root cause's ({', '.join(rc_anomalous)})")
            else:
                v.warnings.append(f"{where}: no anomalous supporting evidence; dropped")
                continue
        if p.action == "scale_workload" and not (p.replicas and 1 <= p.replicas <= 20):
            v.warnings.append(f"{where}: scale_workload needs replicas between 1 and 20; dropped")
            continue
        if p.action == "delete_pod" and not (p.pod and any(p.pod in blob for blob in seen_pods)):
            v.warnings.append(f"{where}: delete_pod must name a pod seen in evidence; dropped")
            continue
        if report.status == "inconclusive":
            p.risk = "high"  # acting without a known cause is risky by definition
        kept.append(p)
    if len(kept) > MAX_PROPOSALS:
        v.warnings.append(f"only the first {MAX_PROPOSALS} proposals kept")
    return kept[:MAX_PROPOSALS]



def fallback_report(evidence: list[Evidence], reason: str) -> RCAReport:
    """Deterministic report used when the LLM cannot produce valid structured output."""
    anomalous = [e for e in evidence if e.signal == "anomalous"]
    hypotheses = [
        Hypothesis(statement=f"Anomaly observed: {e.summary}", likelihood=0.2, supporting_evidence=[e.id])
        for e in anomalous[:5]
    ]
    return RCAReport(
        status="inconclusive",
        summary=f"Automatic analysis could not produce a structured conclusion ({reason}). "
        f"{len(anomalous)} of {len(evidence)} evidence items show anomalies; see hypotheses.",
        impact="Unknown: not determined automatically.",
        root_cause=None,
        hypotheses=hypotheses,
        recommended_actions=[
            RecommendedAction(
                action="Review the collected evidence manually",
                rationale="The model output failed validation",
                kind="investigate",
                risk="low",
                requires_human_approval=False,
            )
        ],
        open_questions=["Why did the automated analysis fail?"],
    )
