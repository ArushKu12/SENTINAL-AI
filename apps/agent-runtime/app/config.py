from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SENTINEL Agent Runtime"
    environment: str = "development"

    # --- LLM -------------------------------------------------------------
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen3:8b"
    # qwen3 "thinking" output is noisy and slow; off by default.
    ollama_reasoning: bool = False

    control_plane_url: str = "http://localhost:3000"

    # --- Investigation limits -------------------------------------------
    max_agent_iterations: int = 6
    max_tool_calls: int = 16

    # --- Integrations ----------------------------------------------------
    # auto: use a live adapter when it is configured, otherwise the mock.
    # live: never fall back to mock data (unconfigured => "unavailable").
    # mock: always use synthetic data (local dev / demos / tests).
    integrations_mode: Literal["auto", "live", "mock"] = "auto"

    prometheus_url: str | None = None
    prometheus_bearer_token: str | None = None
    prometheus_timeout_seconds: float = 10.0
    prometheus_baseline_offset_minutes: int = 60
    # Range used inside rate()/increase(). Short windows make recovery visible sooner.
    prometheus_rate_window: str = "5m"

    kubernetes_enabled: bool = False
    kubernetes_in_cluster: bool = False
    kubernetes_context: str | None = None
    # Empty list = every namespace the credentials can read.
    kubernetes_allowed_namespaces: list[str] = []
    # Tried in order until one matches pods. {service} is substituted.
    kubernetes_service_selectors: list[str] = [
        "app.kubernetes.io/name={service}",
        "app={service}",
    ]
    kubernetes_log_tail_lines: int = 200

    # Docker (uses DOCKER_HOST or the local socket). Workloads are found by the
    # compose service label, then a `sentinel.service` label, then container name.
    docker_enabled: bool = False
    docker_log_tail_lines: int = 200

    # --- Remediation --------------------------------------------------------
    # Off by default: the runtime refuses every write action until enabled.
    # The control plane's policy engine decides WHEN an action may run; this
    # switch decides whether this runtime is allowed to run actions at all.
    remediation_enabled: bool = False
    remediation_allowed_actions: list[str] = [
        "restart_workload",
        "scale_workload",
        "rollback_workload",
        "delete_pod",
    ]
    remediation_timeout_seconds: float = 60.0
    remediation_max_replicas: int = 20


settings = Settings()
