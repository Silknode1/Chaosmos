import type { AdapterCapabilities, RunEventInput } from '@chaosmos/contracts';
import type { HostContext, NormalizeContext } from '../types';
import { makeEvent, n, parseLine, probeBinary, s, type AuthReading } from './common';

/**
 * Codex CLI adapter (headless `codex exec --json`, JSONL on stdout).
 * Docs: https://developers.openai.com/codex/noninteractive (checked 2026-10-22).
 * Event shapes recorded from 0.163.0 in fixtures/codex/. Model text and
 * command lines are never copied into events — lifecycle only.
 */

export const CODEX_DOCS = 'https://developers.openai.com/codex/noninteractive';

interface CodexItem {
  id?: unknown;
  type?: unknown;
  status?: unknown;
  exit_code?: unknown;
  changes?: unknown;
}

const TOOL_ITEMS: Record<string, string> = { command_execution: 'shell', file_change: 'file_change', mcp_tool_call: 'mcp', web_search: 'web_search' };

export function normalizeCodexJsonLine(line: string, ctx: NormalizeContext): RunEventInput[] {
  const parsed = parseLine(line);
  if (!parsed.ok) return line.trim() ? [makeEvent(ctx, 'codex', 'session.output_available', { externalType: 'non_json_line' })] : [];
  const msg = parsed.value;
  const type = s(msg.type) ?? 'unknown';
  switch (type) {
    case 'thread.started': {
      const threadId = s(msg.thread_id);
      if (threadId && !ctx.sessionId) ctx.sessionId = threadId;
      return [makeEvent(ctx, 'codex', 'session.output_available', { externalType: type, sessionId: threadId })];
    }
    case 'item.started':
    case 'item.completed': {
      const item = (msg.item ?? {}) as CodexItem;
      const itemType = s(item.type) ?? 'unknown';
      const tool = TOOL_ITEMS[itemType];
      if (!tool) return []; // agent_message, reasoning, plan updates: text stays out of events
      const externalType = `${type}/${itemType}`;
      if (type === 'item.started') return [makeEvent(ctx, 'codex', 'tool.started', { externalType, tool, toolUseId: s(item.id) })];
      const exitCode = n(item.exit_code);
      const failed = item.status === 'failed' || (exitCode !== undefined && exitCode !== 0);
      const files = Array.isArray(item.changes) ? item.changes.length : undefined;
      return [makeEvent(ctx, 'codex', failed ? 'tool.failed' : 'tool.completed', { externalType, tool, toolUseId: s(item.id), exitCode, files, isError: failed })];
    }
    case 'turn.completed': {
      const usage = (msg.usage ?? {}) as Record<string, unknown>;
      // Tokens only — Codex reports no cost, and on a ChatGPT login the run counts against plan limits.
      return [makeEvent(ctx, 'codex', 'session.output_available', { externalType: type, outcome: 'success', inputTokens: n(usage.input_tokens), cachedInputTokens: n(usage.cached_input_tokens), outputTokens: n(usage.output_tokens), reasoningTokens: n(usage.reasoning_output_tokens) })];
    }
    case 'turn.failed':
    case 'error':
      return [makeEvent(ctx, 'codex', 'session.output_available', { externalType: type, outcome: 'error' })];
    default:
      return [makeEvent(ctx, 'codex', 'session.output_available', { externalType: type })];
  }
}

/**
 * Folds the stream into the run's answer: the last agent message is the
 * result text (an untrusted artifact), `turn.completed` marks success and
 * `turn.failed`/`error` mark failure. Undefined until the turn ends.
 */
export function createCodexResultTracker(): { push(line: string): void; result(): { text?: string; isError: boolean } | undefined } {
  let text: string | undefined;
  let ended: 'ok' | 'error' | undefined;
  return {
    push(line) {
      const parsed = parseLine(line);
      if (!parsed.ok) return;
      const msg = parsed.value;
      if (msg.type === 'item.completed') {
        const item = (msg.item ?? {}) as { type?: unknown; text?: unknown };
        if (item.type === 'agent_message' && s(item.text)) text = s(item.text);
      } else if (msg.type === 'turn.completed') ended ??= 'ok';
      else if (msg.type === 'turn.failed' || msg.type === 'error') ended = 'error';
    },
    result: () => (ended ? { ...(text ? { text } : {}), isError: ended === 'error' } : undefined),
  };
}

/** Parse `codex login status`; the key fragment it prints is discarded. */
export function parseCodexLoginStatus(out: string, code: number | null): AuthReading {
  if (code !== 0) return { authenticated: 'missing', authMethod: 'unknown' };
  if (/api key/i.test(out)) return { authenticated: 'ready', authMethod: 'api_key' };
  if (/chatgpt/i.test(out)) return { authenticated: 'ready', authMethod: 'subscription' };
  return { authenticated: 'ready', authMethod: 'unknown' };
}

export function probeCodex(host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  return probeBinary(
    {
      provider: 'codex',
      bin: 'codex',
      versionArgs: ['--version'],
      auth: { args: ['login', 'status'], parse: parseCodexLoginStatus },
      base: {
        supportedModes: ['headless', 'protocol', 'interactive-pty'],
        structuredEvents: true,
        toolApprovalHandoff: false,
        resume: false,
        tokenUsage: 'actual',
        supportsInterrupt: true,
        notes: [
          'Headless `codex exec --json` (JSONL). Chaosmos runs it with its own sandbox (read-only or workspace-write, network off), approvals never, no web search, plugins/apps/hooks disabled.',
          'turn.completed reports token usage only, never a cost.',
          'An API-key login bills per token to that key; a ChatGPT login draws on the plan.',
          `Docs: ${CODEX_DOCS}`,
        ],
      },
    },
    host,
  );
}
