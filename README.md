# SENTINEL

**An autonomous, self-hostable AI SRE.** SENTINEL takes the alerts you already have,
investigates them against your real infrastructure, explains the root cause with cited
evidence, proposes a fix from a closed catalog of safe actions, executes it when your
policy allows, and verifies that the system actually recovered before it closes the incident.

![SENTINEL incident page](docs/media/incident.png)

**Demo video:** [docs/media/sentinel-demo.mp4](docs/media/sentinel-demo.mp4) (about one minute).

It runs next to whatever you already operate: Prometheus + Alertmanager for signals,
Kubernetes or plain Docker for workloads, and a local LLM through Ollama. Nothing leaves
your network.

```
 Alertmanager ─▶ Control plane ─▶ Agent runtime ─▶ Prometheus / Kubernetes / Docker
   (webhook)      NestJS+Postgres   FastAPI+LangGraph      (read-only tools)
                     │                   │
                     │  ◀── grounded RCA + proposed actions (closed catalog)
                     ▼
               Policy engine ──▶ human approval (dashboard) or auto-approve
                     │
                     ▼
               Execute (runtime) ──▶ Verify (same signals, no LLM) ──▶ RESOLVED
                                                            └──▶ back to INVESTIGATING
```

## Why it is safe to run

SENTINEL is built around one rule: **the model suggests, code decides.**

| Layer | What enforces it |
|---|---|
| Investigation is read-only | Tools only `get`/`list`/`log`; Kubernetes RBAC in `infra/k8s/sentinel-readonly-rbac.yaml` |
| The model cannot invent facts | Every claim must cite evidence ids (`E1…`); `ground_report` drops unknown citations and caps confidence |
| Signals are computed, not judged | `anomalous`/`normal` comes from thresholds in code, not from the LLM |
| The model cannot invent actions | Proposals must come from a 4-action catalog, target the investigated workload and cite anomalous evidence |
| Execution is off by default | `REMEDIATION_ENABLED=false` and `REMEDIATION_ALLOWED_ACTIONS` on the runtime |
| A human decides by default | Autonomy mode `SUPERVISED`; policy rules (first match wins, no match = approval) |
| Nothing resolves on faith | A deterministic verifier re-checks the same metrics and workload health |
| Everything is accountable | An audit log entry is written in the same DB transaction as each decision |

## Quickstart (Docker Compose, about 5 minutes)

Requirements: Docker, and [Ollama](https://ollama.com) on the host with a tool-calling model.

```bash
ollama pull qwen3:8b
docker compose -f deploy/docker-compose.yml up -d --build
```

Open the dashboard at **http://localhost:8080**. The stack includes Postgres, Prometheus,
Alertmanager, a demo `payments-api` and a load generator. Then break something:

```bash
curl -X POST localhost:8081/chaos/pool-exhaustion
```

Within about a minute Prometheus fires `HighErrorRate`, SENTINEL opens an incident,
reads the real metrics and container logs, finds the connection pool exhaustion and
proposes `restart_workload`. Approve it in the dashboard, watch the container restart,
and see the incident resolve once verification passes. Full walkthrough: [docs/demo.md](docs/demo.md).

No Ollama on the host? Run `docker compose -f deploy/docker-compose.yml --profile ollama up -d`
with `OLLAMA_BASE_URL=http://ollama:11434`, then `docker compose exec ollama ollama pull qwen3:8b`.

## Connect it to your own stack

1. **Point Alertmanager at SENTINEL.** Add a webhook receiver:
   ```yaml
   receivers:
     - name: sentinel
       webhook_configs:
         - url: http://<control-plane>:3000/api/v1/alerts/webhook
           send_resolved: true
   ```
   Alerts need a `service` label (and ideally `namespace` and `environment`).
2. **Give the runtime read access.** Set `PROMETHEUS_URL`, and either
   `KUBERNETES_ENABLED=true` (apply `infra/k8s/sentinel-readonly-rbac.yaml`) or
   `DOCKER_ENABLED=true`.
3. **Match your metric names.** The default PromQL templates expect
   `http_requests_total{service,namespace,status}` and
   `http_request_duration_seconds_bucket`. See [docs/configuration.md](docs/configuration.md).
4. **Optionally allow actions.** Set `REMEDIATION_ENABLED=true`, narrow
   `REMEDIATION_ALLOWED_ACTIONS`, apply `infra/k8s/sentinel-remediator-rbac.yaml` per namespace,
   and write policies in the dashboard.

## Repository layout

```
apps/control-plane   NestJS 12 + Prisma 7. Alerts, incidents, investigations queue,
                     policy engine, remediation + verification, audit log, REST API
apps/agent-runtime   FastAPI + LangGraph + Ollama. Agent loop, tools, evidence model,
                     grounding, action runner, verifier, integration adapters
apps/dashboard       React 19 + Vite + Tailwind v4 operator UI
deploy/              docker-compose quickstart, Prometheus rules, Alertmanager config
examples/demo-app    Breakable payments-api with Prometheus metrics
infra/k8s            RBAC: cluster-wide read-only role, per-namespace remediator role
docs/                Configuration reference, demo guide
```

## Developing

```bash
# Agent runtime (port 8001)
cd apps/agent-runtime && python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env && .venv/bin/uvicorn app.main:app --reload --port 8001
.venv/bin/pytest

# Control plane (port 3000): needs a Postgres URL in .env
cd apps/control-plane && npm install && cp .env.example .env
npx prisma migrate deploy --config prisma7.config.ts && npm run start:dev
npm test

# Dashboard (port 5173, proxies /api to localhost:3000)
cd apps/dashboard && npm install && npm run dev
```

No infrastructure at hand? Run the runtime with `INTEGRATIONS_MODE=mock REMEDIATION_ENABLED=true`
and the control plane with `DEMO_MODE=true`, then use **Try a demo alarm** in the dashboard.
Mock evidence is always flagged `synthetic` in reports and in the UI.

## Using the dashboard

The dashboard opens with a short guided tour (replay it any time with the **?** button).

| Page | What it is for |
|---|---|
| **Home** | Open incidents, what needs you, and live activity |
| **Needs you** | Fixes waiting for your approval, and incidents the AI handed back to a person |
| **Incidents** | Every incident with its cause, suggested fix, checks and full timeline |
| **Rules** | The autonomy mode (Watch only, Ask me first, Auto-fix) and which fixes may run on their own |
| **Connections** | What the runtime can reach (Prometheus, Kubernetes, Docker, Ollama) |
| **Activity log** | Every decision, by a person or by SENTINEL |

Dark and light themes are available from the top bar.

| Home | Needs you |
|---|---|
| ![Home](docs/media/home.png) | ![Needs you](docs/media/needs-you.png) |

## API

All routes are under `/api/v1`. When `SENTINEL_API_TOKEN` is set, send `Authorization: Bearer <token>`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/alerts/webhook` | Alertmanager webhook (v4 payload) |
| GET | `/incidents`, `/incidents/:id` | Incidents with alerts, timeline, investigations, actions, verifications |
| POST | `/incidents/:id/investigations` | Re-run an investigation |
| POST | `/incidents/:id/resolve` | Mark an incident resolved by hand `{actor, note}` |
| GET | `/incidents/attention` | Incidents that need a person, and why |
| GET | `/investigations/:id` | Full RCA report and evidence |
| GET | `/actions?status=PENDING_APPROVAL` | Remediation actions |
| POST | `/actions/:id/approve`, `/actions/:id/reject` | Human decision `{actor, note}` |
| GET/PUT/POST/PATCH/DELETE | `/policies`, `/policies/autonomy`, `/policies/rules/:id` | Autonomy mode and rules |
| GET | `/overview`, `/audit`, `/system/integrations` | Dashboard data |
| GET | `/health/live`, `/health/ready` | Liveness, readiness (DB + runtime) |

## Status

Working: alert ingestion and grouping, durable investigation queue, agent with Prometheus /
Kubernetes / Docker tools, grounded RCA, remediation proposals, policy engine, approvals,
execution, verification, auto-resolution, audit log, dashboard, compose quickstart.

Next: Helm chart, Slack/Teams notifications, PagerDuty/Opsgenie inputs, investigation
playbooks per alert type, multi-replica control plane (pg-boss), evaluation harness for RCA quality.

Contributions welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
