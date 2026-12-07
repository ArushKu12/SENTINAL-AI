# Contributing

Thanks for helping. A few ground rules keep SENTINEL safe to run against production.

## Principles

1. **The model suggests, code decides.** Anything that affects safety (signals, citations,
   which actions exist, whether they run) is enforced in code with tests, never in a prompt.
2. **Read-only by default.** New tools must not change state. New actions go into the
   catalog (`apps/agent-runtime/app/actions/catalog.py`), an executor, the policy DTO list,
   the remediator RBAC and the docs, in one change.
3. **Every decision is audited** in the same transaction as the change.

## Setup and checks

```bash
cd apps/agent-runtime && .venv/bin/pytest          # Python tests
cd apps/control-plane && npm test && npx tsc --noEmit
cd apps/dashboard && npm run build
```

## Adding an integration

Implement the `MetricsProvider`, `ClusterProvider` or `ActionExecutor` protocol in
`apps/agent-runtime/app/integrations/base.py`, return `Evidence` with a code-computed
`signal`, wrap untrusted text (logs, events) as data, register it in
`registry.py`, and add tests with a fake client (see `tests/test_kubernetes.py`).

## Pull requests

Keep them focused, include tests, and describe how you verified the change.
