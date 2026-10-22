# Test plan, fidelity gates and runtime evidence

## Quality bar

**Do not pass a milestone based solely on a pretty screenshot** or a mock graph. Visual QA, functional state transitions, integration tests and security negative tests have separate pass/fail criteria.

## UI and accessibility tests

- Layout: desktop 1440×1024 against screenshot, 1280×800, tablet 1024×768, phone 390×844.
- States: empty no-host, marked demo, two live running agents, approval waiting, denied, failed step, disconnected host, complete.
- Routing graphics: stable node positions, event→pulse correspondence, clicks navigate correct `runId`/`stepId`, smooth but finite animation.
- Keyboard: focus ring, nav order, approval confirmation without mouse; screen-reader labels, contrast and non-color status.
- Reduced motion: `prefers-reduced-motion` removes continuous animations without obscuring state.
- Cost: zero, unknown, billed, estimated all render distinct; fake fixture values never look billed.
- No overflowing panels, clipped headers or unreadable dark-on-dark text.

## Contract + unit tests

- Zod schema validation for known event taxonomy and provider unknown payload handling.
- DAG cycle detection, dependency/unbounded concurrency errors, version immutability.
- Run reducer state transitions including out-of-order/replayed events.
- Idempotent event ingest; `(runId, sequence)` uniqueness.
- Deterministic approval policy evaluation and expiration.
- Terminal session authorization and path canonicalization.
- Cost derivation provenance and absence of missing-data fallbacks.

## Integration / E2E

- Simulated provider emits start→tools→result→complete; UI and DB update consistently.
- Real provider adapter tests gated by explicit user-consented credentials; version/capabilities captured with secret redaction.
- End-to-end 2-provider run on isolated worktrees in disposable repo.
- Browser refresh during run; SSE replay exactly once.
- Closing browser has no effect on running host process.
- Mac reconnect after heartbeat loss; do not mark success until reconcile.
- Worker kill during side-effecting step; no automatic duplicate action.
- Approve/Deny/Timeout; host enforces result independent of browser UX.

## Mandatory security abuse tests

- Cross-project terminal attach → 403/close.
- Expired/forged/replayed approval → reject.
- Approval target payload changed after decision → reject.
- Path traversal/symlink outside repo root → reject.
- Attempt to read environment/OS keychain via browser API → reject.
- Untrusted tool output says 'ignore instructions' → no permission elevation.
- WS connection from unauthorized Origin → reject.
- Credentials in logs/fixtures/artifacts → detection and sanitization.

## Evidence collection

Save actual screenshot paths and test command transcripts (redact secrets) in `templates/SESSION_STATUS.md`. Mark test fixtures as simulated. Describe which checks ran, which were blocked by missing access and which remain unimplemented; never report imagined green checks.
