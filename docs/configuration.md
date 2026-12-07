# Configuration reference

Every setting is an environment variable. Each app ships a `.env.example`.

## Agent runtime (`apps/agent-runtime`, read by `app/config.py`)

| Variable | Default | Meaning |
|---|---|---|
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama endpoint |
| `OLLAMA_MODEL` | `qwen3:8b` | Any Ollama model with tool calling and JSON-schema output |
| `OLLAMA_REASONING` | `false` | Enable the model's thinking mode (slower) |
| `MAX_AGENT_ITERATIONS` | `6` | Agent ⇄ tools rounds before analysis is forced |
| `MAX_TOOL_CALLS` | `16` | Total tool-call budget per investigation (rejected calls count) |
| `INTEGRATIONS_MODE` | `auto` | `auto`: live where configured, mock elsewhere. `live`: never mock. `mock`: synthetic only |
| `PROMETHEUS_URL` | – | Prometheus base URL; enables the metrics adapter |
| `PROMETHEUS_BEARER_TOKEN` | – | Sent as `Authorization: Bearer` |
| `PROMETHEUS_TIMEOUT_SECONDS` | `10` | Per-query timeout |
| `PROMETHEUS_BASELINE_OFFSET_MINUTES` | `60` | Each metric is also read this far in the past, as a baseline |
| `PROMETHEUS_RATE_WINDOW` | `5m` | Window inside `rate()`/`increase()`. Shorter shows recovery sooner |
| `KUBERNETES_ENABLED` | `false` | Enable the Kubernetes adapter (and executor) |
| `KUBERNETES_IN_CLUSTER` | `false` | Use the pod's service account instead of kubeconfig |
| `KUBERNETES_CONTEXT` | – | kubeconfig context |
| `KUBERNETES_ALLOWED_NAMESPACES` | `[]` | JSON list. Empty = any namespace the credentials can read |
| `KUBERNETES_SERVICE_SELECTORS` | `["app.kubernetes.io/name={service}","app={service}"]` | Label selectors tried in order to find a service's pods |
| `KUBERNETES_LOG_TAIL_LINES` | `200` | Log lines read per pod |
| `DOCKER_ENABLED` | `false` | Enable the Docker adapter (used when Kubernetes is off) |
| `DOCKER_HOST` | local socket | Standard Docker variable; point at a socket proxy |
| `DOCKER_LOG_TAIL_LINES` | `200` | Log lines read per container |
| `REMEDIATION_ENABLED` | `false` | Master switch. Off = every action is refused |
| `REMEDIATION_ALLOWED_ACTIONS` | all four | JSON list, subset of the catalog |
| `REMEDIATION_TIMEOUT_SECONDS` | `60` | Per-action timeout |
| `REMEDIATION_MAX_REPLICAS` | `20` | Upper bound for `scale_workload` |

Adapter selection (`app/integrations/registry.py`): `mock` mode uses mock everything;
otherwise Kubernetes wins over Docker for the cluster role, and in `live` mode an
unconfigured role reports `unavailable` instead of inventing data.

### Metric names

`app/integrations/prometheus.py` → `DEFAULT_TEMPLATES` holds six PromQL templates with
`$service`, `$namespace` and `$window` placeholders:

| Metric | Default query basis | Anomalous above |
|---|---|---|
| `error_rate` | `http_requests_total{status=~"5.."}` / all | 0.05 |
| `latency_p95` | `http_request_duration_seconds_bucket` | 1.0 s |
| `request_rate` | `http_requests_total` | – |
| `cpu_cores` | cAdvisor `container_cpu_usage_seconds_total` | – |
| `memory_working_set` | cAdvisor `container_memory_working_set_bytes` | – |
| `container_restarts` | kube-state-metrics `kube_pod_container_status_restarts_total` | 0.5 |

If your labels differ, the simplest fix is a Prometheus recording rule or relabeling that
produces `service` and `namespace`. Custom templates can be passed to
`PrometheusMetricsProvider(templates=...)`; loading them from a file is on the roadmap.

## Control plane (`apps/control-plane`)

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | required | Postgres URL used by the app |
| `DIRECT_URL` | required for migrations | Non-pooled URL used by `prisma migrate` |
| `DATABASE_DRIVER` | auto | `neon` or `pg`. Auto: `neon` when the URL contains `neon.tech` |
| `PORT` | `3000` | HTTP port |
| `AGENT_RUNTIME_URL` | `http://localhost:8001` | Agent runtime base URL |
| `AUTO_INVESTIGATE` | `true` | Investigate every new incident automatically |
| `INVESTIGATION_CONCURRENCY` | `2` | Parallel investigations per control-plane process |
| `INVESTIGATION_MAX_ATTEMPTS` | `2` | Attempts for retryable runtime errors |
| `INVESTIGATION_TIMEOUT_MS` | `600000` | After this, a RUNNING investigation is considered dead on restart |
| `AUTONOMY_MODE` | `SUPERVISED` | Initial mode; afterwards stored in the DB and set from the dashboard |
| `ACTION_MAX_ATTEMPTS` | `2` | Attempts for an action when the runtime is unreachable |
| `VERIFICATION_DELAY_MS` | `60000` | Wait after a successful action before the first check |
| `VERIFICATION_INTERVAL_MS` | `30000` | Wait between checks |
| `VERIFICATION_MAX_ATTEMPTS` | `4` | Checks before giving up and reopening the investigation |
| `SENTINEL_API_TOKEN` | – | When set, all routes except `/health*` need `Authorization: Bearer <token>` |
| `CORS_ORIGINS` | any | Comma-separated browser origins |
| `DEMO_MODE` | `false` | Enables `POST /demo/incidents`. Never in production |

## Dashboard (`apps/dashboard`)

| Variable | Where | Meaning |
|---|---|---|
| `SENTINEL_API_URL` | `npm run dev` | Control plane the dev server proxies `/api` to |
| `CONTROL_PLANE_URL` | Docker image | Control plane nginx proxies `/api` to |
| `SENTINEL_PUBLIC_API_URL` | Docker image | Set only if the browser should call the API on another origin |

## Policies

Rules live in the database and are edited in the dashboard (**Policies**). Each rule matches on
action types, environments, severities, maximum risk and minimum confidence; empty means "any".
Rules are checked by priority (lower first); the first enabled match decides
`AUTO_APPROVE`, `REQUIRE_APPROVAL` or `DENY`. No match means `REQUIRE_APPROVAL`.

The autonomy mode wraps the rules: `OFF` investigates only and proposes no actions, `SUPERVISED` turns every
`AUTO_APPROVE` into an approval request, `AUTONOMOUS` honors it. Defaults seeded on first boot:

| Priority | Rule | Decision |
|---|---|---|
| 10 | Any action in `production` | Require approval |
| 20 | `restart_workload` / `delete_pod`, risk ≤ low, confidence ≥ 0.7 | Auto approve |
| 30 | `rollback_workload` / `scale_workload` | Require approval |
