# Claude Code stream-json fixtures

## `stream-json.recorded-2.1.306.jsonl`: recorded, redacted

A real owner-authorized session, recorded on 2026-10-22 and covered by `claude.test.ts`.

- **Session:** Claude Code 2.1.306, signed in to a claude.ai Pro subscription. It ran in a disposable clone of `github.com/Silknode1/Chaosmos` (commit `c4a5c73`).
- **Command** (prompt on stdin, scrubbed environment):

  ```
  claude -p --output-format stream-json --verbose --safe-mode --restricted --strict-mcp-config \
    --tools Read,Glob,Grep --permission-mode dontAsk --permission-prompts none \
    --no-session-persistence --model sonnet --effort low --max-budget-usd 0.50
  ```

- **Redaction:** done with `node scripts/redact-stream-fixture.mjs <raw> <fixture>`.
  - Model text, tool output and `result` are replaced by `[redacted …: N chars]`.
  - Session ids and uuids become placeholders.
  - The home directory becomes `/Users/REDACTED`.
  - The unredacted raw recording stays in `local-run-data/smoke/`, which is gitignored.
- **Observed in this recording:**
  - The first line is `system/init`. Its `tools` list is exactly `["Glob","Grep","Read"]`, and `permissionMode` is `"dontAsk"`.
  - `apiKeySource` is `"none"`, which matches a subscription login.
  - There is a `rate_limit_event` line that is not in the headless docs. It carries `rate_limit_info.unifiedWindows.{five_hour,seven_day}.utilization`.
  - `tool_result` blocks omit `is_error` on success.
  - The last line is `result/success`, which carries `total_cost_usd`. The docs describe that value as a client-side estimate.

## `stream-json.documented-shape.jsonl`: constructed, not recorded

This file was built from documented message shapes and was kept for its edge cases: tool errors, `permission_denied`, `api_retry` and a planted fake secret.

The `tool_name`/`tool_use_id` keys on `system/permission_denied` are still unverified, because the recorded session had no denials.

The deliberate test markers in it are:
- **`ASSISTANT_TEXT_MUST_NOT_LEAK`:** must never be copied into events.
- **`sk-ant-FAKE…`:** a fake credential, not a real key.

Sources (checked 2026-10-22): https://code.claude.com/docs/en/headless
