# Verified starting references (recheck before coding)

Validated at document preparation time: 2026-10-20. CLI interfaces and vendor licensing/auth expectations change. Work should open official docs in its own environment and confirm installed versions before implementing.

| Topic | Official source | Key takeaway |
|---|---|---|
| ghostty-web | https://github.com/coder/ghostty-web | Browser terminal emulator, Ghostty WASM parser, xterm.js-like API; **not a shell backend** |
| ghostty-web demo safety | https://github.com/coder/ghostty-web#try-it | Starts a local real shell; avoid exposing to internet |
| Claude Agent SDK | https://code.claude.com/docs/en/agent-sdk/overview | Structured Claude Code agent execution in a host process |
| Codex app-server | https://developers.openai.com/codex/app-server | Inspect documented integration protocol/version for server-side sessions and events |
| Gemini CLI headless | https://geminicli.com/docs/cli/headless/ | `-p`, JSON and streaming JSON with tool/result events |
| Grok CLI headless | https://docs.x.ai/build/cli/headless-scripting | `grok -p`, streaming JSON and session arguments; **do not blanket-auto-approve** |
| React Flow | https://reactflow.dev/ | Interactive DAG/workflow builder |
| Tailscale Serve | https://tailscale.com/docs/reference/tailscale-cli/serve | Private network service exposure (check setup and access policy) |

**Avoid assumptions:** Subscription access does not imply permitted SDK/API usage; CLI versions differ; not all adapters provide usage, resumption, approvals or cost; only measured capabilities should be enabled in UI.
