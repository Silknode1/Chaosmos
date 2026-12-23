# Chaosmos Session Status

**Date:** 2026-12-22 (last update; the sections below are dated)

**Milestone:** M0 and M1 are complete. **M2's first live vertical slice is complete.** A real Claude Code plan step now runs on this Mac, end to end.

**Workspace/repo:** `~/Projects/Chaosmos`. Local branch `master` tracks `origin/main` on `github.com/Silknode1/Chaosmos` (public). The owner approved the push on 2026-10-22.

**Disposable target repo:** `github.com/Silknode1/Chaosmos` (public). It is cloned to `~/ChaosmosWorkspaces/repos/Silknode1-Chaosmos`, and nothing is pushed.

**Preview:** not deployed. Local:
- `npm run dev` gives a simulated-only stack.
- `npm run dev:api:live` + `npm run dev:web` + `npm run daemon:execute` gives live runs. Open http://127.0.0.1:3000.

## Handoff, 2026-12-22 (night): dependency security sweep and routing fix

**Start here.** `master` = `origin/main` = `995bd14`. No open PRs, no extra worktrees, no remote branches besides `main`. `npm audit`: 0 vulnerabilities.

**Live mode is OFF.** The running stack was restarted with plain `npm run dev`, which is simulated-only, and no `daemon:execute` worker is running. The worker probably exited with a 401 when worktree e2e runs took port 4000. To restore live mode:
1. Stop the simulated `npm run dev`.
2. Start `npm run dev:api:live` and `npm run dev:web`.
3. Then start `npm run daemon:execute`.

Don't re-enroll the host. Agents must not start the worker without the owner.

Merged tonight (all rebase-merged, GitGuardian green):

| PR | Commit | What |
|---|---|---|
| #1 | `17a3b9d` | Next.js 16.4.2 → **16.5.3**, from `next upgrade --agent=security`. Fixes 7 moderate GHSAs (use-cache leaks/poisoning, SVG optimizer bypass, Edge HttpOnly cookie, forwarded-response injection). Sets `experimental.agentUpgrade: 'security'` in `apps/web/next.config.ts`. |
| #2 | `e151385` | vite 8.3.5 → **8.4.5** (transitive, via vitest), lockfile only. Fixes **critical** GHSA-p4f5-76q4-ffq7 (dev-server RCE). |
| #3 | `b27d9ab` | Commits `apps/web/AGENTS.md`, which `next dev` 16.5.3 generates (`node_modules/next/dist/server/lib/generate-agent-files.js`). |
| #4 | `fea0cd5` | Root `package.json` override: `@esbuild-kit/core-utils` → `esbuild ">=0.25.0 <1"`. Fixes 4 moderate GHSA-67mh-4wv8-2f99 findings via drizzle-kit 0.31.11, which is the latest stable but still declares the deprecated `@esbuild-kit/esm-loader`. Unreachable before (drizzle-kit never imports it; only `transform` is used). **Remove the override when drizzle-kit 1.0 is stable.** |
| #5 | `995bd14` | `projectRouting`: exact workflow scoping (no `?? workflowId` fallback); `unmappedRuns` counts only missing/unknown IDs, not other known workflows; optional `registry` parameter (`WorkflowRegistry`, default `BUILTIN_WORKFLOWS`) as the seam for DB `workflow_versions`. Supersedes Codex run `run_dDtQQqZD4Ge5`. Its remote branch is deleted; commit `b804cd54` can be re-pushed if ever needed. |

Verified on merged `995bd14`: `npm run check` passes (typecheck + **139/139** Vitest), `npm run e2e` **13/13**, `next build` clean (12 routes).

Gotchas learned:
- **npm install-scripts policy:** it blocks the `esbuild`/`fsevents` postinstalls. Left unapproved on purpose, and everything passes without them.
- **`gh pr merge --delete-branch`** removes the matching local worktree and branch. Run from a checkout of the head branch, it switches you onto a new local `main`: switch back to `master` and delete it.
- **`next upgrade --agent=security`** checks open PRs for a `<!-- next-upgrade: security; path="apps/web" -->` marker; keep that marker in upgrade PRs. Run its telemetry report from `apps/web`. Run from elsewhere, it can't read the version.
- **Fresh worktrees:** a per-workspace `npm install -w` installs only part of the tree; run a full root install before verifying. After hand-editing `package-lock.json`, prove it with `rm -rf node_modules && npm ci`.
- **Playwright** `reuseExistingServer: true` silently tests whatever is on :3000/:4000. Make sure the right checkout owns those ports before trusting e2e.
- **LocatorJS:** the hydration-mismatch noise in e2e logs (`data-locator-hook-status-message`) comes from the LocatorJS Chrome extension, not the app.

Next three:
1. Restore the live stack (above) and confirm the worker shows healthy in Fleet.
2. Wire `unmappedRuns` into the Overview so a non-zero count is visible.
3. When DB-backed workflows land, pass the registry into `projectRouting` and remove the `BUILTIN_WORKFLOWS` coupling in `missions.ts`, `jobs.ts` and `server.ts`.

## Update, 2026-10-22 (night): Codex as a second agent, and host checks on agent branches

- **Codex runner (`codex-cli 0.163.0`, ChatGPT login):** Codex can now take the plan role, the implement role, or both, alongside Claude Code.
  - **Command line:** the host runs `codex exec --json --ephemeral --ignore-user-config --ignore-rules` with its own sandbox (`read-only` for plans; `workspace-write` with `network_access=false` for implement steps) and these settings: `approval_policy="never"`, `web_search="disabled"`, `allow_login_shell=false`, `shell_environment_policy.inherit="core"`.
  - **Features switched off:** plugins, apps, hooks, multi-agent, browser, computer use, image generation and tool suggestions, each with its own `--disable` flag. The prompt goes on stdin.
  - **Code:** `apps/host-daemon/src/executor/codex.ts`. The normalizer and result tracker are in `packages/adapters/src/providers/codex.ts`.
  - **Docs used:** developers.openai.com/codex/noninteractive and the learn.chatgpt.com config reference and advanced-config pages.
- **Finding: plugin MCP servers.** `--ignore-user-config` alone still started an installed Codex plugin's MCP server (Firecrawl). The `--disable` list stops it; stderr was empty afterwards. Recorded fixtures and notes are in `packages/adapters/fixtures/codex/`.
- **Codex limits to know:**
  - Codex can run commands inside its sandbox, such as tests when implementing. The sandbox limits writes and network, **not reads**, and the composer says so.
  - The host's allowed-path check still decides what gets committed.
- **Subscription guard:** both providers now refuse to run unless their CLI reports a subscription login (`requireSubscription`, default true).
  - Codex is off until the owner runs `chaosmos-host enable-provider codex`. It is enabled on this Mac.
- **Host checks on agent branches** (`chaosmos-host set-checks --id … --setup "<cmd>" --test "<cmd>"`):
  - **What runs:** owner-set commands only, run as argv with no shell, in the committed worktree, with the allowlisted env plus `CI=1`, in their own process group, with a time limit.
  - **Results:** the output becomes `checks.log`. A failure fails the step, so no approval is requested and the branch stays local. A pass is stated in the approval's rationale.
  - **Not sandboxed:** this runs the repo's code as the owner.
  - **Configured for `proj_silknode1_chaosmos`:** `npm ci --prefer-offline --no-audit --no-fund --ignore-scripts`, then `npm run check`, with a 10-minute limit.
- **Agent branch `chaosmos/run_D0SQpjZxPa6X` tested by hand:** in a throwaway worktree, a clean `npm ci` took 5 s, then **115/115 tests passed** in 8 s.
- **Real Codex run `run_qfybXUHJjoZG`:** a read-only plan on `Silknode1/Chaosmos`. It took 61 s, ran 6 sandboxed shell reads, and produced a 4.9 KB plan for showing plan usage on Fleet, with `path:line` citations. It was paid by the ChatGPT plan. Screenshot: `docs/screenshots/tour/13-codex-plan-run.png`.
- **Fix:** process cleanup now ends in SIGKILL (SIGINT, then SIGTERM, then SIGKILL). An orphaned test double from an earlier, interrupted test run had been left running for 3 h.
- **Push approval for `run_D0SQpjZxPa6X`:** the owner asked in chat for it to be approved. The auto-mode safety check blocked the agent from confirming it (self-approval), so it is **still pending** in Approvals for the owner to click.
- **Tests:** Vitest **135/135** (new: Codex normalizer against the recordings, Codex argv, Codex plan → implement through approval, mixed providers, `turn.failed`, API-key refusal, and checks that pass, fail or hang), typecheck clean, Playwright **13/13**.

## Update, 2026-10-22 (evening): plan, then implement, then approval, then push

- **New `plan-implement` workflow:** Plan (read-only), then Implement (repo-write), then Approval, then Push branch. It is live-capable, with Claude Code as the only agent runner.
- **Implement step, on the host:**
  - Claude Code gets `--tools Read,Glob,Grep,Edit,Write --permission-mode acceptEdits`, still with `--safe-mode --restricted` and no shell.
  - The plan artifact is handed over as untrusted context.
  - The host stages the diff and checks every changed path against the mission's allowed paths with `checkChangedPaths`. Symlinks and `..` are rejected.
  - If the check passes, it commits to a new local branch `chaosmos/<runId>` (author "Chaosmos agent (Claude Code)"). It never touches the default branch.
  - It uploads `patch.diff` (or `patch.rejected.diff`) and `implementation-summary.md`, then removes the worktree. The branch stays.
- **Approval gate:**
  - The scheduler requests a `git_push_branch` approval whose hash binds the remote, branch, commit and `force: false`. It waits up to 24 h.
  - **Granted:** a push job is queued.
  - **Denied or expired:** the run is cancelled and the branch stays local.
- **Push step, on the host:**
  - The host re-reads the branch commit and the `origin` URL from the real clone.
  - It sends that descriptor to `POST /hosts/:id/jobs/:jobId/grant`, which verifies and burns the single-use grant.
  - Only then does it run `git push origin refs/heads/<branch>:refs/heads/<branch>` (no force, no tags).
  - The host policy must also have `allowPush: true` for the project (`allow-project … --allow-push`).
- **Tests:**
  - 6 new end-to-end tests run against a real HTTP control plane, a temporary git repo and a local bare remote.
  - They cover a successful push of exactly the approved commit, files outside the allowed paths, a symlink, no changes, a denial, a moved branch, push disabled by policy, and a grant replayed or used for a different commit.
  - New policy unit tests cover path containment and the push descriptor.
  - Totals: Vitest **122/122**, typecheck clean, Playwright **13/13**.
- **Real run `run_D0SQpjZxPa6X`** against `Silknode1/Chaosmos`, task "fix projectRouting's unmapped-workflow bug":
  - Plan took 27 s and implement 23 s, 8 tool calls each, estimated $0.17 in total (Pro plan, not billed per run).
  - The commit `9b5c86e` changed 2 files under `packages/telemetry/src/`.
  - The agent said it couldn't run tests. I ran them on its branch in a scratch clone: telemetry **9/9**, typecheck clean.
  - The run is **waiting for the owner's approval** to push `chaosmos/run_D0SQpjZxPa6X` to GitHub.
  - **Not yet verified:** that `git push` works from the daemon's scrubbed environment with the owner's credential helper.
- **Composer:** in live mode you choose "Plan only" or "Plan → implement". It explains write and push limits and the allowed paths, and agent roles default to Claude Code.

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

## Next three prioritized actions (superseded where noted)

> Action 1 below is done: the plan → implement → approval → push workflow shipped in the evening update.


1. **Write-capable implement step.** This needs an owner decision.
   - Run Claude Code (or Codex, once its billing is decided) in its own worktree with `acceptEdits`.
   - Diff the result into a `patch` artifact and keep the worktree.
   - Enforce allowed paths on the produced diff.
   - Gate any push/PR behind the existing hash-bound approval grant.
2. **Second live provider.** Record a `codex exec --json` or `gemini -p --output-format stream-json` fixture, then add a runner behind the same lease and policy contract.
3. **Routing map and PTY.** Project live runs of any workflow on the routing map. Then add PTY transport and ghostty-web behind a session-scoped WebSocket ticket.
