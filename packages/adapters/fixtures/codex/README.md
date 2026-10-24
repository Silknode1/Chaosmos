# Codex CLI fixtures

Recorded 2026-10-22 with `codex-cli 0.163.0`, signed in with ChatGPT (`codex login status` → "Logged in using ChatGPT"), against a two-file scratch repository with no project data. Local paths were replaced with `/workspace` and `~`. Nothing else was edited.

Command line, the same one the host builds (`apps/host-daemon/src/executor/codex.ts`). The prompt goes on stdin:

```
codex exec --json --ephemeral --ignore-user-config --ignore-rules --color never
  --sandbox read-only | workspace-write [-c sandbox_workspace_write.network_access=false]
  -c approval_policy="never" -c web_search="disabled" -c allow_login_shell=false
  -c shell_environment_policy.inherit="core"
  --disable plugins --disable remote_plugin --disable apps --disable hooks --disable multi_agent
  --disable browser_use --disable browser_use_external --disable computer_use
  --disable image_generation --disable in_app_browser --disable skill_mcp_dependency_install
  --disable tool_suggest -
```

| File | Sandbox | What it shows |
|---|---|---|
| `exec-json.recorded-0.163.0.read.jsonl` | read-only | `thread.started` → `command_execution` (`cat`) → `agent_message` → `turn.completed` with token usage |
| `exec-json.recorded-0.163.0.write.jsonl` | workspace-write, network off | a failed command (`exit_code` 1, `status: failed`), a `file_change` (`kind: add`), `curl` blocked by the sandbox (`exit_code` 6) |

What the recordings established:

- **Plugin MCP servers:** `--ignore-user-config` alone still started an MCP server from an installed Codex plugin; stderr showed Firecrawl failing auth. The `--disable` list above stops that; stderr was empty afterwards.
- **No cost field:** `turn.completed.usage` reports tokens only, with no dollar amount. With a ChatGPT login, the run counts against the plan's usage limits.

Docs used:

- https://developers.openai.com/codex/noninteractive (non-interactive mode, `--json` event types, sandbox defaults)
- https://learn.chatgpt.com/docs/config-file/config-reference (`approval_policy`, `web_search`)
- https://learn.chatgpt.com/docs/config-file/config-advanced (`sandbox_workspace_write.network_access`, `shell_environment_policy`, `allow_login_shell`)
