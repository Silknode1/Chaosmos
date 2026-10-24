# CLAUDE.md — Claude Code project instructions

Read `AGENTS.md`, `BLUEPRINT.md`, the relevant `docs/*.md`, and `docs/SECURITY.md` before substantial changes. Do not assume this session is authorized to deploy, install provider SDKs, approve shell tool access or connect cloud accounts.

When implementing: start with a short execution plan, write one runnable vertical slice, add verification, and report real commands/tests. For a provider integration, document installed CLI version and exact official docs used; add a capability probe and sanitized fixture. For UI, compare 1440×1024 screenshot to `references/aetherops-ui-reference.png`, then check mobile and reduced-motion. Separate simulated from live data at source and in the UI.

Safe completion report: implemented files, working behaviors, tests actually run, screenshot/preview artifacts (if available), blocked real integrations, and next three tasks. Never claim a remote host or model was contacted without evidence.

## Working in this repo (as built 2026-10-21)

- Run: `npm run dev` (API :4000 + web :3000). Verify: `npm run check` (typecheck 9 workspaces + Vitest) and `npm run e2e` (Playwright, reuses the dev stack). Status lives in `SESSION_STATUS.md`.
- Prefix npm/npx with `env -u NODE_ENV` if your shell exports `NODE_ENV=production`.
- Internal packages are consumed as TypeScript source (`exports: ./src/index.ts`); no build step. The web app lists them in `transpilePackages`.
- One reducer (`packages/orchestration/src/reducer.ts`) feeds both server projections and browser replay — change it once, never fork it in the UI.
- PGlite is single-connection: never query the outer `db` inside a `db.transaction()` callback; pass `tx` through, and write rejection audits after the transaction.
- Everything from the simulation engine is `source: demo`, `simulated: true`; ingest policy rejects simulated "billed" cost and live adapter events while `ENABLE_REAL_EXECUTION=false`.
- Proxy CSRF check compares `Origin` host with the request `Host` header (Next normalizes `nextUrl` to `localhost`).
- Visual QA: `node scripts/screenshot.mjs`, `scripts/visual-compare.mjs`, `scripts/check-overflow.mjs`. Playwright reuses a cached Chromium via `scripts/chromium.mjs` when its pinned revision isn't installed.
- Never run provider sessions (`claude -p`, `grok -p`, ACP) without explicit owner approval.
  - Owner approval so far (2026-10-22): Claude Code and Codex runs on their subscription logins (Claude Pro, ChatGPT), against the disposable `Silknode1/Chaosmos` clone only. The host refuses either CLI on an API-key login (`requireSubscription`).
  - Probes run `--version` plus each CLI's own auth-status command.
- Live path (ADR-0009): host policy `local-run-data/host-daemon/policy.json` is the allowlist.
  - The host builds argv itself and passes the goal on stdin.
  - Child processes get the allowlisted env only (`apps/host-daemon/src/executor/env.ts`). Don't use `--bare`, because it ignores subscription logins.
- Write steps commit only to `chaosmos/<runId>` branches after the host's allowed-path check. Pushes need the owner's approval in the app *and* `allowPush` in the host policy. Never approve on the owner's behalf.
- Codex runs with its own sandbox plus `--disable` for plugins/apps/hooks: `--ignore-user-config` alone still loads plugin MCP servers (see `packages/adapters/fixtures/codex/README.md`).
- Host checks (`set-checks`) run repo code unsandboxed as the owner after the commit; a failure blocks the push approval.
- `npm run start -w @chaosmos/host-daemon` already includes `run`; call other subcommands with `npx tsx src/cli.ts <cmd>` from `apps/host-daemon`.
- Tests that touch providers use `apps/host-daemon/test-fixtures/fake-claude.mjs` and `fake-codex.mjs`. The e2e suite must never click "Start live mission".
