# ZenOS Runtime Harness Contract

Runtime guardrails adapted from the AgentKit + Mekong CLI harness model and enforced in Level 1 code.

## 1. Context Budget (`proxy/src/workflow/context-compactor.js` — `CONTEXT_BUDGET`)

| Slot | Token Ceiling | Enforcement |
|---|---|---|
| System prompt | `<= 4,000` | `CONTEXT_BUDGET.systemPromptMax` |
| Conversation history | `<= 12,000` (compact at `10,000`) | `compactMessages()` sliding window |
| Tool output | `<= 8,000` | `truncateToolOutput()` |
| Active file context | `<= 16,000` | `CONTEXT_BUDGET.activeFileMax` |
| Total ceiling | `<= 40,000` | `CONTEXT_BUDGET.totalCeiling` |

## 2. High-Risk Approval Gates (`proxy/src/approval-gate.js` — `HIGH_RISK_ACTIONS`)

The following 6 actions require explicit human approval via `ApprovalGate` before execution:
1. `prod_db_mutation` — Deleting or modifying production database records
2. `push_main` — Pushing or promoting directly into `main`
3. `publish_package` — Publishing packages to public registries
4. `billing_config_change` — Modifying billing or payment configuration
5. `external_communication` — Sending external messages or client API calls
6. `secret_rotation` — Rotating secrets or credentials

## 3. Opt-in Observability (`observability/`)

ZenOS Proxy exposes Prometheus metrics at `GET /v1/telemetry/metrics` (`text/plain; version=0.0.4`).
To start the optional local-only (`127.0.0.1`) OTel + Prometheus + Grafana stack (with `m1max-health.json`):

```bash
cp observability/.env.observability.template observability/.env.observability
docker compose -f observability/docker-compose.observability.yml up -d
# Grafana UI: http://127.0.0.1:3001
```
