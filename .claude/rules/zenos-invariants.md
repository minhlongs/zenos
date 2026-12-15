# ZenOS Project Invariants (Judgment-Level Prose Only)

Mechanical constraints (`< 200 LOC`, `workspace-fs.js` confinement, port `20129` SSOT,
dual-key promotion, and thin `.claude/` checks) are enforced by ESLint, `loc-guard`,
and `.github/workflows/ci.yml`. Keep this file strictly for judgment calls:

- **Apple Silicon Metal Concurrency**: Keep local LLM concurrency at `1` by default and
  respect `ak host gate` / `host-pressure.js` backpressure signals before fanning out
  parallel builds or inference runs.
- **Socratic Architecture Review**: Before decomposing a high-blast-radius module or
  changing a public contract, run a brief Socratic trade-off check (Advocate, Adversary,
  Synthesizer) and record the chosen boundary in `plans/`.
- **Single Source of Truth**: Keep runtime logic 100% Node.js (`proxy/`, `cli/`) +
  Next.js (`frontend/`). External business platforms communicate over HTTP/MCP boundaries
  only — never vendor unrelated runtimes or global `~/.claude/` skills into this repo.
- **Entrypoint**: See root `CLAUDE.md`, `docs/code-standards.md`, and `docs/harness-contract.md`.
