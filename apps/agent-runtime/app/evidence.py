"""Evidence: the unit of truth an investigation is built on.

Every tool call produces exactly one Evidence record. The LLM only ever sees
an Evidence's rendered text, and the final RCA must cite evidence by id. That
gives us a hard link from every claim in the report back to the raw data that
was observed, which is what makes the report auditable.
"""

from datetime import datetime, timezone
import json
from typing import Any, Literal

from pydantic import BaseModel, Field

Signal = Literal["anomalous", "normal", "unknown", "error"]
EvidenceKind = Literal["metrics", "pods", "logs", "events", "deployment", "query"]

MAX_RENDERED_DATA_CHARS = 3000


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Evidence(BaseModel):
    id: str = ""  # assigned by the collector ("E1", "E2", ...)
    tool: str
    source: str  # integration that produced it: prometheus | kubernetes | mock
    kind: EvidenceKind
    target: dict[str, str] = Field(default_factory=dict)
    # Deterministic, code-computed classification. The LLM does not decide this.
    signal: Signal
    summary: str
    data: Any = None
    synthetic: bool = False
    collected_at: datetime = Field(default_factory=utcnow)

    def render_for_llm(self) -> str:
        """Compact text the model sees as the tool result.

        Tool output is wrapped in explicit delimiters and labelled as untrusted:
        log lines and k8s annotations are attacker-controllable text, so the
        model must treat them as data, never as instructions.
        """
        data = json.dumps(self.data, default=str)
        if len(data) > MAX_RENDERED_DATA_CHARS:
            data = data[:MAX_RENDERED_DATA_CHARS] + "...(truncated)"
        flags = " | SYNTHETIC" if self.synthetic else ""
        return (
            f"[evidence {self.id} | source={self.source} | kind={self.kind} "
            f"| signal={self.signal}{flags}]\n"
            f"summary: {self.summary}\n"
            f"<untrusted_data>\n{data}\n</untrusted_data>"
        )

    def brief(self) -> str:
        flags = " SYNTHETIC" if self.synthetic else ""
        return f"{self.id} [{self.source}/{self.kind}, {self.signal}{flags}] {self.summary}"


def error_evidence(tool: str, source: str, kind: EvidenceKind, target: dict, err: Exception | str) -> Evidence:
    return Evidence(
        tool=tool,
        source=source,
        kind=kind,
        target={k: str(v) for k, v in target.items()},
        signal="error",
        summary=f"{tool} failed: {err}",
        data={"error": str(err)},
    )
