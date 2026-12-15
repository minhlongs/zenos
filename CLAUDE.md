# ZenOS — Agent Entrypoint

Local AI Workstation (Apple Silicon): Node.js Proxy (`:20129`) + Next.js 14 Dashboard (`:3000`) + CLI (`cli/bin/{zen,cook,goal}`).
Global AgentKit (`~/.claude/`, `ak 3.4.0`) provides shared `/ak-*` skills and hooks. Do NOT copy stock skills into `.claude/`.

## Commands (run heavy tasks via `ak host gate`)
- Bootstrap: `npm run bootstrap`
- Health check: `npm run doctor`
- Full verification: `ak host gate -- npm run verify:all`
- Proxy tests only: `npm run test:proxy`
- E2E smoke (Playwright + CLI): `npm run verify:factory`

## Non-Negotiable Invariants (Enforced by CI / ESLint / Level 1 APIs)
- **Port SSOT**: Default proxy port is `20129`. Frontend reads `ZENOS_PROXY_URL` from `frontend/src/lib/zenos-config.ts` (`NEXT_PUBLIC_ZENOS_URL`). CLI reads `cli/lib/proxy-client.js`. Never hardcode `:4000`.
- **Single SSE**: Dashboard opens ONE `EventSource` via `FactoryEventsProvider` (`frontend/src/context/FactoryEventsProvider.tsx`).
- **Workspace Confinement**: All file I/O in `proxy/src/workflow/` must go through `proxy/src/workspace-fs.js` (wrapping `path-guard.js`). Direct `fs`/`node:fs` imports in `proxy/src/workflow/` are banned by ESLint.
- **File Ceiling**: Every file in `proxy/src/` and `frontend/src/` must stay strictly `< 200 LOC` (enforced by `npm run check:loc`).
- **Zero 3rd-Party Deps in Workflow**: `proxy/src/` HTTP shell uses `express`, `cors`, `helmet`; `proxy/src/workflow/` uses Node.js built-ins only.
- **Dual-Key Merge**: `PrStager.promote()` requires verified Key 1 (real test pass) + Key 2 (`loc-guard` valid) + `ApprovalGate` clearance.

## Feature / Entry-Point Map
| Subsystem | Proxy Route / Core | Frontend Client & Console |
|---|---|---|
| Core Proxy & Health | `proxy/src/app.js`, `routes-messages.js`, `host-pressure.js` | `zenos-client.ts`, `TelemetryCards.tsx` |
| Telemetry & Metrics | `proxy/src/telemetry.js`, `routes-telemetry.js` (`/metrics`) | `EventsLog.tsx`, `observability/` (opt-in) |
| Factory & Goals | `workflow/routes-factory.js`, `goal-manager.js`, `cook-runner.js` | `ZenStudio.tsx`, `CookConsole.tsx`, `GoalPipeline.tsx` |
| ReAct & Swarm | `workflow/react-agent-loop.js`, `swarm-orchestrator.js` | `AgentConsole.tsx`, `SwarmConsole.tsx` |
| Refactor & Worktree | `workflow/routes-refactor.js`, `routes-worktree.js`, `worktree-jail.js` | `RefactorConsole.tsx`, `WorktreeConsole.tsx` |
| Brainstorm (Gate 15) | `workflow/routes-brainstorm.js`, `deep-code-inspector.js` | `BrainstormConsole.tsx` |

## Docs & Plans
- Standards: `docs/code-standards.md` | Harness: `docs/harness-contract.md` | Plans: `plans/`
