# Demo walkthrough

Two ways to show SENTINEL working end to end.

## A. Real signals (Docker Compose)

```bash
ollama pull qwen3:8b
docker compose -f deploy/docker-compose.yml up -d --build
```

| URL | What |
|---|---|
| http://localhost:8080 | SENTINEL dashboard |
| http://localhost:9090 | Prometheus (try `rate(http_requests_total[1m])`) |
| http://localhost:9093 | Alertmanager |
| http://localhost:8081 | Demo `payments-api` |

1. Open the dashboard. **Integrations** should show Prometheus (metrics), Docker (cluster and
   executor) and remediation enabled with `restart_workload` available.
2. Break the service:
   ```bash
   curl -X POST localhost:8081/chaos/pool-exhaustion
   ```
   About 85% of payments now fail after a slow wait, the container logs
   `pool exhausted` errors and its health check turns unhealthy.
3. After 30 s above 5% errors, Prometheus fires `HighErrorRate`; Alertmanager posts it to
   SENTINEL about 10 s later. An incident appears and the investigation starts
   (the incident page shows **Investigating…**; a local 8B model takes about a minute).
4. The RCA cites the error-rate metric, the unhealthy container and the log lines. A
   `restart_workload` proposal shows up under **Remediation** and in **Approvals**.
5. Click **Approve & execute**. The runtime restarts the `payments-api` container (in-memory
   chaos state is gone, so the restart really fixes it). The incident moves to **Verifying**.
6. After `VERIFICATION_DELAY_MS` (45 s in compose) the verifier re-reads the same metrics
   and container health. When they are back to normal the incident resolves on its own,
   and the timeline and **Audit log** show every step and who decided it.

To show hands-off mode, switch **Policies → Autonomous**. The seeded rule at priority 20
auto-approves a low-risk `restart_workload` with confidence ≥ 0.7 outside production, so
break the service again (after `POST /chaos/off` or a restart) and no click is needed.

Other chaos modes: `POST /chaos/latency` (p95 > 1 s, fires `HighLatencyP95`), `POST /chaos/off`.

## B. No infrastructure (mock integrations)

```bash
# runtime
INTEGRATIONS_MODE=mock REMEDIATION_ENABLED=true uvicorn app.main:app --port 8001
# control plane
DEMO_MODE=true VERIFICATION_DELAY_MS=5000 VERIFICATION_INTERVAL_MS=5000 npm run start:dev
# dashboard
npm run dev
```

Use **Simulate incident** in the dashboard header. The mock world is stateful: a restart
"heals" the service for ten minutes, so verification passes for the right reason. Every
report is marked `synthetic`.

## Recording tips

- Keep the incident detail page open: it refreshes every 3 s and the lifecycle stepper
  advances on its own.
- Expand an evidence row to show the raw tool output behind a citation.
- End on the **Audit log**: policy decision → human approval → execution → auto-resolve.
