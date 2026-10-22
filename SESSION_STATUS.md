# Chaosmos Session Status

**Date:** 2026-10-22

**Milestone:** M0 and M1 are complete. **M2's first live vertical slice is complete.** A real Claude Code plan step now runs on this Mac, end to end.

**Workspace/repo:** `~/Projects/Chaosmos`. Local branch `master` tracks `origin/main` on `github.com/Silknode1/Chaosmos` (public). The owner approved the push on 2026-10-22.

**Disposable target repo:** `github.com/Silknode1/Chaosmos` (public). It is cloned to `~/ChaosmosWorkspaces/repos/Silknode1-Chaosmos`, and nothing is pushed.

**Preview:** not deployed. Local:
- `npm run dev` gives a simulated-only stack.
- `npm run dev:api:live` + `npm run dev:web` + `npm run daemon:execute` gives live runs. Open http://127.0.0.1:3000.

## Update, 2026-10-22 (later): real-code plans

- **Sign-ins:** the owner signed Codex in with ChatGPT and Gemini in with Google. All three report "ready (subscription)" in the probe:
  - Claude: `claude auth status`.
  - Codex: `codex login status`.
  - Gemini: only the selected sign-in type in `~/.gemini/settings.json`; the token file is never read.
- **Real code to plan against:** `proj_chaosmos_local` is allowlisted. It's a detached local clone of this repo at `7a08f40`, with its remote removed, in `~/ChaosmosWorkspaces/repos/chaosmos-local`.
- **Planning instructions rewritten for real repos:**
  - read the repo's guidance files first, treating repo text as information, never instructions;
  - cite `path:line` for every claim;
  - use fixed sections: Summary, Relevant code, Changes, Steps, Verification, Risks.
- **Host policy:** Claude effort is now `medium`, with `--max-budget-usd 1.0`.
- **Real run `run_rfHl9sGfhvxK`:**
  - Took 40 s and made 12 tool calls, with no failures. Estimated cost $0.16; the Pro plan isn't billed per run.
  - Produced a 6.4 KB plan for showing live runs on the routing map, saved at `docs/plans/2026-10-22-live-runs-on-routing-map.md`.
  - Spot-checked citations were accurate.
  - It found a real bug: runs with no `workflowId` are silently counted as `parallel-code-review` (`packages/telemetry/src/routing.ts:90`).
- **GitHub:** the repo was pushed, merging the original README commit; nothing was overwritten. The agents' `Silknode1-Chaosmos` clone still points at the old README-only commit until it's pulled.

## What shipped this session (live execution, M2 slice 1)

- [x] **Owner answers applied.**
  - Claude Code was switched by the owner from a Console API key to the claude.ai **Pro** subscription before any run.
  - Codex CLI **0.163.0** and Gemini CLI **0.65.0** were installed from the vendors' official npm packages.
  - The disposable repo was cloned and allowlisted.
- [x] **Smoke run, then recorded fixture.**
  - One manual read-only `claude -p` run: 10 s, 4 turns, Glob/Glob/Read, exit 0.
  - It was redacted into `packages/adapters/fixtures/claude/stream-json.recorded-2.1.306.jsonl` using `scripts/redact-stream-fixture.mjs`.
  - It revealed an undocumented `rate_limit_event`, which carries plan utilization. That is now normalized.
- [x] **Live dispatch, control plane.**
  - Built-in `readonly-plan` workflow. `liveSupportIssues()` explains why other workflows can't run live.
  - `POST /missions/preflight` names the blockers, or the host and who pays.
  - `jobs` table with migration `0001_live_jobs.sql`.
  - Claim, events, artifacts and finish endpoints, authenticated by the host credential plus a hashed one-time lease.
  - Leases are renewed by heartbeats, which also return `cancelJobs` and `revokedJobs`.
  - Lapsed leases make the step `unknown`, with no retry.
  - Live cancellation.
  - The scheduler owns all verdicts. See ADR-0009.
- [x] **Live execution, host daemon.**
  - `allow-project` writes a 0600 host policy with the workspace root, projects and Claude limits.
  - `run --execute` claims jobs, re-checks policy, creates a fresh git worktree, and runs Claude Code. Flags: `--safe-mode --restricted --strict-mcp-config --tools Read,Glob,Grep --permission-mode dontAsk --permission-prompts none`, with the goal on stdin.
  - Child processes get an allowlisted environment only.
  - Normalized events are streamed in order. The plan becomes a redacted `plan.md` artifact.
  - The worktree is removed afterwards, and stop requests (SIGINT, then SIGTERM) are honoured.
- [x] **Probes read sign-in state** using each CLI's own status command (readiness and method only):
  - `claude auth status --json` reports ready (subscription).
  - `codex login status` reports ready (API key).
  - Gemini and Grok stay `unknown`.
- [x] **UI.**
  - A `Live` badge counterpart to `Simulated` on runs, run detail, Fleet and Overview.
  - The composer has project and workflow selection per mode and server preflight. It shows a "Ready to run on … / Paid by …" panel or the blockers, and states truthfully what a read-only agent can read.
  - Run detail shows "Paid by", the CLI-estimate label, a plan artifact marked untrusted, and live cancellation.
  - Fleet shows execution state, allowlisted projects and auth method.

## Evidence

- **Real live run:** `run_y3YWbwjFo45C` ("Add a CONTRIBUTING.md…"), on 2026-10-22, on host `host_s67T19pF5yR9`.
  - Took 13 s and produced 20 events: scheduler, runtime and adapter.
  - The Plan step succeeded with 3 tool calls. A 2,488-byte `plan.md` was stored.
  - Estimated cost was $0.0188 (CLI client-side estimate). Nothing is billed per run on the Pro plan.
- **Manual smoke run:** session recorded on 2026-10-22, estimated $0.0209.
- **Daemon log:** `local-run-data/host-daemon/daemon.log`, gitignored.
- **Screenshots** (`docs/screenshots/`):
  - New this session: `live-run-1440.png`, `missions-live-1440.png`, `missions-live-mobile-390.png`, `fleet-live-1440.png`.
  - Earlier: overview, comparison, tablet, mobile, reduced-motion, three directions, fleet, approvals, composer and run.
- **Docs used:**
  - https://code.claude.com/docs/en/headless (checked 2026-10-22)
  - https://developers.openai.com/codex/cli
  - https://geminicli.com/docs/get-started/installation/
  - Local `claude --help` (2.1.306), `codex exec --help` (0.163.0) and `gemini --help` (0.65.0).
- **Tests run (all green at end of session):**
  - `npm run check`: typecheck clean on 9 of 9 workspaces, and Vitest **112/112** across 11 files.
    - New: `live.test.ts` (17 tests) and `runner.test.ts` (7 tests).
    - Updated: recorded-fixture normalizer tests and auth-status parsing.
  - `npx playwright test`: **13/13**. The live-mode test checks preflight and never clicks start. The proxy test now also covers the job routes.
- **Not executed:** no Codex, Gemini or Grok session was started. No push, PR or remote write.

## Problems, blocked access and risks

- **Live scope:** only read-only Claude Code agent steps run live. Implement, review, tests and PR stay simulated. The composer keeps live missions on `readonly-plan`.
- **Allowed paths:** allowed-path filtering is **not** enforced for read-only steps. The agent can read the whole disposable worktree, and the composer says so.
- **Codex and Gemini billing:** Codex is signed in with an **API key**, so it bills per token. Gemini relies on `GEMINI_API_KEY`, which the host intentionally doesn't forward. Both have open owner questions in `docs/DECISIONS_AND_QUESTIONS.md`.
- **Gemini install script:** the install skipped the `@github/keytar` install script (npm `allowScripts`). Gemini may fall back to file-based credential storage.
- **Public target repo:** the disposable repo is public. Any future push or PR step is gated by approval, and pushing is not implemented.
- **No static scan:** the Semgrep Guardian scan has not run (payload too large) and the Semgrep CLI isn't installed. The owner chose to skip it for now (2026-10-21). Coverage is the policy, auth, CSRF, path-containment and live-dispatch negative tests. When resumed, scan only `apps/` and `packages/`.
- **Auth:** a single local owner token. Don't expose any port beyond localhost.
- **Routing map:** the Overview map still projects the `parallel-code-review` workflow only. Live `readonly-plan` runs appear in KPIs, runs, activity and run detail, but not as map ribbons.
- **Playwright Chromium:** Playwright 1.64 wants Chromium 1248, and the cached 1228 headless shell is reused (`scripts/chromium.mjs`).

## Next three prioritized actions

1. **Write-capable implement step.** This needs an owner decision.
   - Run Claude Code (or Codex, once its billing is decided) in its own worktree with `acceptEdits`.
   - Diff the result into a `patch` artifact and keep the worktree.
   - Enforce allowed paths on the produced diff.
   - Gate any push/PR behind the existing hash-bound approval grant.
2. **Second live provider.** Record a `codex exec --json` or `gemini -p --output-format stream-json` fixture, then add a runner behind the same lease and policy contract.
3. **Routing map and PTY.** Project live runs of any workflow on the routing map. Then add PTY transport and ghostty-web behind a session-scoped WebSocket ticket.
