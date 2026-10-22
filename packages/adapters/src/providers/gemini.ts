import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AdapterCapabilities, RunEventInput } from '@chaosmos/contracts';
import type { HostContext, NormalizeContext } from '../types';
import { makeEvent, n, parseLine, probeBinary, s, type AuthReading } from './common';

/**
 * Gemini CLI adapter. Docs: https://geminicli.com/docs/cli/headless/
 * Headless `gemini -p … --output-format stream-json` emits init/message/tool_use/
 * tool_result/error/result events. UNVERIFIED against a local install (gemini is
 * not installed on the probed host) — re-check field names before enabling.
 */

export const GEMINI_DOCS = 'https://geminicli.com/docs/cli/headless/';

/**
 * Gemini CLI has no auth-status command. Its settings file records which sign-in
 * the owner picked; only that field is read — never the token file.
 */
export function parseGeminiSettings(json: string): AuthReading {
  try {
    const d = JSON.parse(json) as { selectedAuthType?: unknown; security?: { auth?: { selectedType?: unknown } } };
    const t = d.selectedAuthType ?? d.security?.auth?.selectedType;
    if (t === 'oauth-personal') return { authenticated: 'ready', authMethod: 'subscription' };
    if (t === 'gemini-api-key' || t === 'vertex-ai') return { authenticated: 'unknown', authMethod: 'api_key' };
    return { authenticated: 'unknown', authMethod: 'unknown' };
  } catch {
    return { authenticated: 'unknown', authMethod: 'unknown' };
  }
}

export async function probeGemini(host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  const caps = await probeGeminiBinary(host);
  if (!caps.installed) return caps;
  let reading: AuthReading = { authenticated: 'unknown', authMethod: 'unknown' };
  try {
    reading = parseGeminiSettings(readFileSync(path.join(os.homedir(), '.gemini', 'settings.json'), 'utf8'));
  } catch {
    // no settings file → never signed in through the CLI
  }
  return { ...caps, ...reading, probeMethod: `${caps.probeMethod.replace('; auth state not inspected', '')}; auth from ~/.gemini/settings.json selected sign-in type only` };
}

function probeGeminiBinary(host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  return probeBinary(
    {
      provider: 'gemini',
      bin: 'gemini',
      versionArgs: ['--version'],
      base: {
        supportedModes: ['headless', 'interactive-pty'],
        structuredEvents: true,
        toolApprovalHandoff: false,
        resume: false,
        tokenUsage: 'unknown',
        supportsInterrupt: false,
        notes: [
          'Headless stream-json event types (init/message/tool_use/tool_result/error/result) taken from docs; unverified against a local install.',
          'Token usage is reported but no trusted price → cost provenance "unknown" unless a dated rate card is supplied.',
          `Docs: ${GEMINI_DOCS}`,
        ],
      },
    },
    host,
  );
}

export interface GeminiNormalizeOptions {
  /** USD per 1M tokens {input, output} from a dated, documented rate card. */
  rate?: { input: number; output: number; rateVersion: string };
}

export function normalizeGeminiStreamLine(line: string, ctx: NormalizeContext, opts: GeminiNormalizeOptions = {}): RunEventInput[] {
  const parsed = parseLine(line);
  if (!parsed.ok) return line.trim() ? [makeEvent(ctx, 'gemini', 'session.output_available', { externalType: 'non_json_line' })] : [];
  const msg = parsed.value;
  const type = s(msg.type) ?? 'unknown';
  switch (type) {
    case 'init':
      if (s(msg.session_id) && !ctx.sessionId) ctx.sessionId = s(msg.session_id);
      return [makeEvent(ctx, 'gemini', 'session.output_available', { externalType: 'init', model: s(msg.model) })];
    case 'message':
      return []; // model text never becomes an event
    case 'tool_use':
      return [makeEvent(ctx, 'gemini', 'tool.started', { externalType: 'tool_use', tool: s(msg.tool_name) ?? s(msg.name) ?? 'unknown', toolUseId: s(msg.tool_id) ?? s(msg.id) })];
    case 'tool_result': {
      const failed = s(msg.status) === 'error' || msg.is_error === true;
      return [makeEvent(ctx, 'gemini', failed ? 'tool.failed' : 'tool.completed', { externalType: 'tool_result', toolUseId: s(msg.tool_id) ?? s(msg.id), isError: failed })];
    }
    case 'error':
      return [makeEvent(ctx, 'gemini', 'session.output_available', { externalType: 'error', severity: s(msg.severity) })];
    case 'result': {
      const failed = s(msg.status) === 'error' || msg.is_error === true;
      const out = [makeEvent(ctx, 'gemini', failed ? 'step.failed' : 'step.completed', { externalType: 'result', status: failed ? 'failed' : 'succeeded' })];
      const stats = (msg.stats ?? msg.usage) as Record<string, unknown> | undefined;
      if (stats && typeof stats === 'object') {
        const input = n(stats.input_tokens) ?? n(stats.inputTokens);
        const output = n(stats.output_tokens) ?? n(stats.outputTokens);
        if (opts.rate && input !== undefined && output !== undefined) {
          const amount = (input * opts.rate.input + output * opts.rate.output) / 1_000_000;
          out.push(makeEvent(ctx, 'gemini', 'cost.observed', { externalType: 'result', amount, currency: 'USD', provenance: 'estimated', rateVersion: opts.rate.rateVersion, inputTokens: input, outputTokens: output }));
        } else {
          out.push(makeEvent(ctx, 'gemini', 'cost.observed', { externalType: 'result', amount: null, currency: 'USD', provenance: 'unknown', inputTokens: input, outputTokens: output }));
        }
      }
      return out;
    }
    default:
      return [makeEvent(ctx, 'gemini', 'session.output_available', { externalType: type })];
  }
}
