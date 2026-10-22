# Multi-provider agent adapters: implementation contract

## Fundamental rule

Four tools ≠ one universal protocol. **Probe version/capabilities at runtime** and treat vendor event payloads as external untrusted input. Official docs and installed CLI help take precedence over this guide when flags change. Authorization limits are enforced by AetherOps and its host runtime *regardless* of vendor-specific permission prompts.

## Target adapter interface (conceptual TypeScript)

```ts
interface AgentAdapter {
  id: 'claude' | 'codex' | 'gemini' | 'grok';
  probe(host: HostContext): Promise<AdapterCapabilities>;
  start(input: AgentTask, ctx: ScopedExecutionContext): Promise<SessionHandle>;
  events(session: SessionHandle, afterCursor?: string): AsyncIterable<ProviderEvent>;
  sendInput?(session: SessionHandle, text: string): Promise<void>;
  answerProviderApproval?(session: SessionHandle, decision: ApprovalDecision): Promise<void>;
  interrupt?(session: SessionHandle): Promise<void>;
  resume?(record: SavedSession): Promise<SessionHandle>;
  terminate(session: SessionHandle, reason: string): Promise<void>;
  collectArtifacts(session: SessionHandle): Promise<ArtifactManifest>;
}

type AdapterCapabilities = {
  installed: boolean;
  authenticated: 'ready' | 'missing' | 'unknown';
  version?: string;
  supportedModes: ('interactive-pty' | 'headless' | 'sdk' | 'protocol')[];
  structuredEvents: boolean;
  toolApprovalHandoff: boolean;
  resume: boolean;
  tokenUsage: 'actual' | 'estimated' | 'none';
  supportsInterrupt: boolean;
};
```

## Per provider

### Claude Code
- Prefer **Claude Agent SDK** for structured sessions/tool events/permissions and instrumentation where accessible and licensed; use installed Claude Code CLI via PTY for interactive terminal.
- Do not confuse Anthropic's raw Messages SDK or managed cloud agents with Claude Code on the Mac.
- Check supported auth mechanism and account/API billing requirements for the *selected integration mode*.
- Ref: https://code.claude.com/docs/en/agent-sdk/overview

### Codex CLI
- Investigate the **Codex App Server** protocol and/or officially supported SDK for streaming threads/turns, approvals and resumed sessions; CLI/PTy fallback for interactive work.
- Keep protocol/version adapter behind a tested module; do not invent RPC method strings.
- Ref: https://developers.openai.com/codex/app-server

### Gemini CLI
- Official headless mode supports `-p` and `--output-format stream-json`, with events such as `init`, `message`, `tool_use`, `tool_result`, `error`, and `result` (reconfirm locally before using).
- Separate streaming normalized events from CLI stdout/stderr; never present raw token estimates as billing fact.
- Ref: https://geminicli.com/docs/cli/headless/

### Grok CLI
- Official documentation shows headless `grok -p` and `--output-format streaming-json`, plus ACP (`grok agent stdio`) in its docs. Confirm local version and user permissions; disable automatic updates for scripted sessions when appropriate.
- **Never use `--always-approve` in default operating mode.** Capture requests and route through host-enforced approval policy.
- Ref: https://docs.x.ai/build/cli/headless-scripting

## Adapter test fixtures

For each provider, record (with secrets redacted): `version`, `readiness`, `start`, `tool-use`, `tool-result`, `approval request`, `interrupt`, `resume if supported`, `finish`, `error`, `usage`, `pty output`. Store fixtures under provider-specific dirs as you implement. Run contract tests on provider updates; mark unsupported features in UI instead of faking them.

## Context handoff format

Provider sessions are not magically portable. Exchange a `TaskHandoff` artifact with: pinned `repoCommit`, `taskGoal`, explicit allowed paths, prior `summary`, list of `artifactIds` (commit/patch/test/log), next `acceptanceCriteria`, and `securityClassification`. No vendor-specific hidden reasoning or local secrets copied.

## Authentication and cost truthfulness

CLI subscription entitlements and API billing can differ. Prefer existing logged-in CLI installations *where terms and SDK mode allow*. Never copy provider token files from Mac to cloud. For cloud, require intentionally scoped credentials. Cost observations are `billed | estimated | unknown`; if vendor doesn't expose trustworthy per-run usage, show unknown.
