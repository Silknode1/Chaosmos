# Chaosmos

A private, browser-first **hybrid multi-agent command center**: one control plane coordinating Claude Code, Codex, Gemini CLI and Grok agents across a local Mac worker and (later) an isolated cloud Linux worker — with an event-driven routing map, approval gates, durable run history and truthful cost provenance.

> **Status (2026-10-22): first live slice.** A real **read-only Claude Code plan step** now runs end to end on an enrolled Mac.
>
> 1. The control plane queues the step and leases it to the daemon.
> 2. The daemon runs Claude Code in a fresh git worktree of an allowlisted repo.
> 3. Events and the plan stream back, and the UI labels the run **LIVE**.
>
> All other workflow steps (implement, review, tests, PR) are still **SIMULATED** and labeled that way. See [`SESSION_STATUS.md`](SESSION_STATUS.md) and [ADR-0009](docs/ADR/0009-live-dispatch-pull-model.md).

![Mission Control vs. reference](docs/screenshots/compare-reference-vs-overview.png)

## Quick start

```bash
npm install
npm run dev          # control plane :4000 + web :3000 → http://127.0.0.1:3000
```

Optional — enroll this machine's host daemon (reports real CLI probes; executes nothing):

```bash
npm run probe                                   # read-only: which agent CLIs are installed
# Fleet → "Create enrollment ticket", then:
npx tsx apps/host-daemon/src/cli.ts enroll --ticket <ticket>
npm run daemon                                  # heartbeat + capability reports every 10s
```

First boot seeds a clearly marked demo dataset (the kit's `fixtures/demo-events.jsonl` plus a deterministic week of simulated runs) into an embedded Postgres (PGlite) under `local-run-data/` (gitignored). Set `DATABASE_URL` to use a real Postgres instead.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Control plane (Fastify, tsx watch) + web (Next.js 16) |
| `npm run check` | Typecheck all 9 workspaces + unit/integration tests (Vitest) |
| `npm run e2e` | Playwright E2E against the dev stack (starts it if needed) |
| `npm run probe` / `npm run daemon` | Host daemon: capability probe / heartbeat loop |
| `npm run dev:api:live` | Control plane with `ENABLE_REAL_EXECUTION=true` |
| `npx tsx apps/host-daemon/src/cli.ts allow-project --id proj_x --name <label> --repo <path>` | Allowlist a git checkout inside `~/ChaosmosWorkspaces` (host policy, 0600) |
| `npm run daemon:execute` | Daemon that also claims and runs read-only Claude Code jobs |
| `node scripts/redact-stream-fixture.mjs <raw> <out>` | Redact a recorded provider stream into a committable fixture |
| `npm run db:generate` | Regenerate SQL migrations from `packages/db/src/schema.ts` |
| `node scripts/screenshot.mjs <route> <out.png> [w] [h] [--reduced] [--full]` | Visual QA capture |
| `node scripts/visual-compare.mjs <current.png> <out.png>` | Side-by-side with the reference image |
| `node scripts/check-overflow.mjs <route>` | Lists elements overflowing a 390px phone viewport |

Environment (all optional, see `.env.example`): `API_PORT`, `DATABASE_URL`, `CHAOSMOS_DATA_DIR`, `DEMO_MODE` (default on), `ENABLE_REAL_EXECUTION` (default **false**), `SIM_SPEED`, `CHAOSMOS_API_URL` (web → control plane).

## Architecture (as built)

```
apps/web            Next.js 16 App Router · Tailwind v4 · custom SVG routing map
                    /api/* proxy holds the owner token server-side; CSRF check on mutations
apps/control-plane  Fastify 5 · REST + SSE (replay+tail, cursor dedupe) · simulation engine
                    ingest txn: dedupe → policy → lock run → sequence → project → event + outbox
apps/host-daemon    enroll (one-time ticket) · heartbeat · real CLI capability probes · NO execution
packages/contracts  Zod: RunEvent v1 (mirrors schemas/run-event.schema.json), domain, API DTOs
packages/orchestration  workflow DSL + validator (cycles, gates, deploy ban) · pure run reducer
packages/telemetry  routing projection (lineage lanes, run-count widths, denominators) · KPIs
packages/policy     operation hashing · hash-bound single-use grants · path containment · ingest rules
packages/adapters   AgentAdapter interface · probes · Claude stream-json normalizer · redaction
packages/db         Drizzle schema + migrations · PGlite (default) or postgres.js
```

The browser and the server fold events through the **same reducer** (`packages/orchestration`), so the UI cannot invent a status. Unknown cost is counted, never summed as $0; simulated cost can never be "billed" (rejected at ingest).

## Visual directions

Switch in the sidebar or Settings (persisted; `?direction=` deep-links):

| AetherOps Control Room (default) | Forge Workspace | Synapse Explorer |
|---|---|---|
| ![](docs/screenshots/direction-aetherops-1440.png) | ![](docs/screenshots/direction-forge-1440.png) | ![](docs/screenshots/direction-synapse-1440.png) |

## What is real vs simulated

| Real | Simulated / not yet built |
|---|---|
| Durable event ledger, outbox, SSE replay, projections | Runs of `parallel-code-review` (source `demo`, `simulated: true`) |
| **Live `readonly-plan` runs: Claude Code on the enrolled Mac, leased jobs, plan artifact** | Implement / review / tests / PR steps |
| Approval objects, hash binding, single-use grants, audit log | Cost of simulated runs |
| Host enrollment, heartbeats, revocation, host policy allowlist | Three of the four hosts (fixture records) |
| CLI probes, including sign-in method: Claude Code 2.1.306 (subscription), Codex 0.163.0 (API key), Gemini 0.65.0, Grok 1.1.7 | PTY / ghostty-web terminal (not connected) |
| Owner auth (single-owner token), CSRF and origin checks | Live runners for Codex, Gemini and Grok |

Specs: [`BLUEPRINT.md`](BLUEPRINT.md) · [`docs/`](docs) · decisions in [`docs/DECISIONS_AND_QUESTIONS.md`](docs/DECISIONS_AND_QUESTIONS.md) and [`docs/ADR/`](docs/ADR).
