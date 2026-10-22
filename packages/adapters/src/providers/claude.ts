import type { AdapterCapabilities, RunEventInput } from '@chaosmos/contracts';
import type { HostContext, NormalizeContext } from '../types';
import { makeEvent, n, parseLine, probeBinary, s, type AuthReading } from './common';

/**
 * Claude Code adapter (headless `claude -p --output-format stream-json --verbose`).
 * Docs: https://code.claude.com/docs/en/headless (checked 2026-10-21).
 * Model text is never copied into events — process/tool lifecycle only.
 */

export const CLAUDE_DOCS = 'https://code.claude.com/docs/en/headless';

/** Parse `claude auth status --json`; keeps readiness and method, drops account details. */
export function parseClaudeAuthStatus(out: string, code: number | null): AuthReading {
  try {
    const d = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)) as { loggedIn?: unknown; authMethod?: unknown; subscriptionType?: unknown };
    if (d.loggedIn !== true) return { authenticated: 'missing', authMethod: 'unknown' };
    const method = d.authMethod === 'claude.ai' || typeof d.subscriptionType === 'string' ? 'subscription' : d.authMethod === 'api_key' ? 'api_key' : 'unknown';
    return { authenticated: 'ready', authMethod: method };
  } catch {
    return { authenticated: code === 0 ? 'unknown' : 'missing', authMethod: 'unknown' };
  }
}

export function probeClaude(host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  return probeBinary(
    {
      provider: 'claude',
      bin: 'claude',
      versionArgs: ['--version'],
      auth: { args: ['auth', 'status', '--json'], parse: parseClaudeAuthStatus },
      base: {
        supportedModes: ['headless', 'sdk', 'interactive-pty'],
        structuredEvents: true,
        toolApprovalHandoff: true,
        resume: true,
        tokenUsage: 'estimated',
        supportsInterrupt: true,
        notes: [
          'Structured stream: `claude -p --output-format stream-json --verbose` (NDJSON; last line is a `result` message).',
          'result.total_cost_usd is a client-side estimate per docs → provenance "estimated", never "billed".',
          'Tool approval handoff via --permission-prompt-tool; never use blanket bypass modes.',
          'Scripted runs use --safe-mode --restricted --strict-mcp-config (not --bare: bare mode ignores subscription logins and needs ANTHROPIC_API_KEY).',
          `Docs: ${CLAUDE_DOCS}`,
        ],
      },
    },
    host,
  );
}

interface ContentBlock {
  type?: unknown;
  id?: unknown;
  name?: unknown;
  tool_use_id?: unknown;
  is_error?: unknown;
}

function contentBlocks(msg: Record<string, unknown>): ContentBlock[] {
  const message = msg.message as { content?: unknown } | undefined;
  const content = message?.content;
  return Array.isArray(content) ? (content.filter((b) => b && typeof b === 'object') as ContentBlock[]) : [];
}

export function normalizeClaudeStreamLine(line: string, ctx: NormalizeContext): RunEventInput[] {
  const parsed = parseLine(line);
  if (!parsed.ok) {
    return line.trim() ? [makeEvent(ctx, 'claude', 'session.output_available', { externalType: 'non_json_line' })] : [];
  }
  const msg = parsed.value;
  const type = s(msg.type) ?? 'unknown';
  const subtype = s(msg.subtype);
  const externalType = subtype ? `${type}/${subtype}` : type;
  const sessionId = s(msg.session_id);
  if (sessionId && !ctx.sessionId) ctx.sessionId = sessionId;

  switch (type) {
    case 'system': {
      if (subtype === 'init') {
        return [makeEvent(ctx, 'claude', 'session.output_available', { externalType, model: s(msg.model), sessionId })];
      }
      if (subtype === 'permission_denied') {
        return [makeEvent(ctx, 'claude', 'tool.failed', { externalType, reason: 'permission_denied', tool: s(msg.tool_name) ?? s(msg.tool), toolUseId: s(msg.tool_use_id) })];
      }
      if (subtype === 'api_retry') {
        return [makeEvent(ctx, 'claude', 'session.output_available', { externalType, attempt: n(msg.attempt), error: s(msg.error) })];
      }
      return [makeEvent(ctx, 'claude', 'session.output_available', { externalType })];
    }
    case 'assistant': {
      const out: RunEventInput[] = [];
      for (const block of contentBlocks(msg)) {
        if (block.type === 'tool_use') {
          out.push(makeEvent(ctx, 'claude', 'tool.started', { externalType: 'assistant/tool_use', tool: s(block.name) ?? 'unknown', toolUseId: s(block.id), parentToolUseId: s(msg.parent_tool_use_id) }));
        }
      }
      // Text/thinking blocks intentionally produce no event.
      return out;
    }
    case 'user': {
      const out: RunEventInput[] = [];
      for (const block of contentBlocks(msg)) {
        if (block.type === 'tool_result') {
          const failed = block.is_error === true;
          out.push(makeEvent(ctx, 'claude', failed ? 'tool.failed' : 'tool.completed', { externalType: 'user/tool_result', toolUseId: s(block.tool_use_id), isError: failed }));
        }
      }
      return out;
    }
    case 'rate_limit_event': {
      // Plan quota telemetry (observed in 2.1.306 on a claude.ai subscription).
      const info = (msg.rate_limit_info ?? {}) as Record<string, unknown>;
      const windows = (info.unifiedWindows ?? {}) as Record<string, { utilization?: unknown } | undefined>;
      return [
        makeEvent(ctx, 'claude', 'session.output_available', {
          externalType,
          status: s(info.status),
          rateLimitType: s(info.rateLimitType),
          fiveHourUtilization: n(windows.five_hour?.utilization),
          sevenDayUtilization: n(windows.seven_day?.utilization),
        }),
      ];
    }
    case 'result': {
      // The CLI's own verdict. Step status is decided by the host runtime from
      // the process exit code plus this outcome — never by this line alone.
      const isError = msg.is_error === true || (subtype !== undefined && subtype !== 'success');
      const out: RunEventInput[] = [
        makeEvent(ctx, 'claude', 'session.output_available', {
          externalType,
          outcome: isError ? 'error' : 'success',
          stopReason: s(msg.stop_reason),
          durationMs: n(msg.duration_ms),
          numTurns: n(msg.num_turns),
          permissionDenials: Array.isArray(msg.permission_denials) ? msg.permission_denials.length : undefined,
          sessionId,
        }),
      ];
      const cost = n(msg.total_cost_usd);
      if (cost !== undefined) {
        out.push(makeEvent(ctx, 'claude', 'cost.observed', { externalType, amount: cost, currency: 'USD', provenance: 'estimated', basis: 'claude result.total_cost_usd (client-side estimate)' }));
      }
      return out;
    }
    default:
      return [makeEvent(ctx, 'claude', 'session.output_available', { externalType })];
  }
}

/**
 * The final `result` message carries the run's answer text (for a plan step,
 * the plan itself). It becomes an artifact — untrusted content, kept out of
 * events. Returns undefined for every other line.
 */
export function claudeResultOf(line: string): { text?: string; isError: boolean } | undefined {
  const parsed = parseLine(line);
  if (!parsed.ok || parsed.value.type !== 'result') return undefined;
  const msg = parsed.value;
  const subtype = s(msg.subtype);
  return { text: s(msg.result), isError: msg.is_error === true || (subtype !== undefined && subtype !== 'success') };
}
