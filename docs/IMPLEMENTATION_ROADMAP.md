# Milestones, sequencing and cut lines

## Sequencing principles

A functional vertical slice is more valuable than building 12 disconnected screens. Each milestone ends with a runnable app, a screenshot/recording and an updated `templates/SESSION_STATUS.md`. Timeline is approximate and will be revised once actual access and provider versions are known.

### M0 — Prepare and design (approximately 2–5 focused days)

- [ ] Inspect screenshot and this kit; check environment, actual host access, repo status, auth constraints.
- [ ] Build static pixel-conscious overview screen, mobile flow and design tokens; distinguish simulated badges.
- [ ] Generate three design variants as exploration; default implementation targets AetherOps screenshot hierarchy.
- [ ] Lock run/step lifecycle, event envelope, approval boundary, workflows, architecture ADR.
- [ ] Decide starter host: fake demo first, then Mac with explicit consent.

**Exit:** approved screenshot comparison, documented data contracts and environment inventory.

### M1 — UI + durable simulated event pipeline (approximately 1–2 weeks)

- [ ] Create TypeScript workspace + frontend + Fastify API + Postgres/dev DB.
- [ ] Build Overview route, left nav, KPI row, routing graph with event-driven pulses and labels.
- [ ] Seed `fixtures/demo-events.jsonl` into a clearly marked demo mode.
- [ ] Save/replay normalized events; SSE reconnect with cursor dedupe; filters.
- [ ] Implement Runs, Mission Composer and Approvals in non-executing demo mode.
- [ ] Add Playwright screenshots at 1440, 1024 and 390 widths and reduced-motion audit.

**Exit:** replay survives refresh, UI clearly says simulated, every metric is linked to actual seeded records.

### M2 — Safe Mac agent runtime (approximately 1–2 weeks)

- [ ] Install as non-root host daemon with signed worker registration + host allowlisted repo root.
- [ ] Add provider probes and first structured adapter; log installed versions and capability table.
- [ ] Add second different provider, unique Git worktree per concurrent step, safe timeouts.
- [ ] Implement PTY backend and Ghostty-web as **rendering frontend**.
- [ ] Real events normalized through API, no terminal parsing shortcuts.
- [ ] Add diffs/test reports and approval enforcement with deliberate deny test.

**Exit:** controlled disposable repo with two real provider sessions; browser closing leaves jobs intact.

### M3 — True hybrid (approximately 1–2 weeks)

- [ ] Deploy private authenticated control plane to Linux VM.
- [ ] Add cloud worker in restricted Linux container with scoped auth and resource limits.
- [ ] Allow manual host selection and capability-based routing; no cross-host session transfer.
- [ ] Handle host disconnect, unknown task state, reconciliation and safe idempotent reruns.
- [ ] Implement encrypted artifact retrieval and basic backups.

**Exit:** same UI shows real task execution from both Mac and cloud worker with correct host identity.

### M4 — Repeatable multi-agent orchestration (approximately 2–3 weeks)

- [ ] Versioned DAG execution and durable branching; explicit handoff artifacts.
- [ ] Complete capability-gated provider modules for Claude, Codex, Gemini and Grok.
- [ ] Approval Center with exact requests, TTL, auth, denial, one-use decisions.
- [ ] PR creation only behind explicit review/authorization and safe tests.
- [ ] Run history with replay, artifacts and provider compare mode.

**Exit:** plan → parallel steps → tests/review → approval → PR workflow is demonstrably safe and observable.

### M5 — Private beta hardening (approximately 1–2+ weeks)

- [ ] Accessibility/performance pass; mobile approvals, empty/disconnected states.
- [ ] Cost observations with billed/estimated/unknown provenance; useful analytics.
- [ ] Security negative tests, chaos/disconnect tests, retention/backups, revocation.
- [ ] Cross-provider update fixtures and integration smoke tests.
- [ ] README, local launch/setup, troubleshooting, user-facing FAQ and bug backlog.

**Exit:** private beta without known critical auth/permission holes, with verification evidence.

## First 10 prioritized engineering tickets

1. Scaffold typed monorepo and local developer scripts.
2. Implement global UI tokens and responsive sidebar/topbar.
3. Build screenshot-faithful Overview with empty/demo state.
4. Define validated `RunEvent`, `Run`, `StepRun`, `Approval` data contracts.
5. Seed and persist fixture events with event cursor.
6. Implement D3/SVG routing map with event-derived state and reduced motion.
7. Implement Run Detail screen + event timeline/replay.
8. Build safe host registration + heartbeat and capability matrix.
9. Integrate PTY transport + Ghostty rendering with session auth.
10. Integrate first two provider adapters + Git worktrees and approvals.

## Vertical slice demo script

Start from a disposable example repo. Create a mission with two branches; display both provider nodes as active; simulate/execute output and tests; show a pending approval; deny it and confirm no side effect; then approve a safe PR proposal (not merge) and verify audit log. Reload page and replay the same run; disconnect worker and verify unknown/disconnected representation.

## Checkpoint report format

`What shipped; screenshots/preview; commands/tests verified; actual CLI versions and live adapters; simulated limitations; architectural decisions; security exceptions; blockers; next three tasks; estimated effort.`
