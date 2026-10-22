import type { AdapterCapabilities, RunEventInput } from '@chaosmos/contracts';
import type { HostContext, NormalizeContext } from '../types';
import { makeEvent, parseLine, probeBinary, s } from './common';

/**
 * Grok CLI adapter. Docs: https://docs.x.ai/build/cli/headless-scripting (checked 2026-10-21).
 * Headless: `grok --no-auto-update -p … --output-format streaming-json`; ACP: `grok agent stdio`.
 * The streaming-json event schema is not documented in detail, so the normalizer
 * is a conservative pass-through until a sanitized local fixture is recorded.
 */

export const GROK_DOCS = 'https://docs.x.ai/build/cli/headless-scripting';

export function probeGrok(host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  return probeBinary(
    {
      provider: 'grok',
      bin: 'grok',
      versionArgs: ['--no-auto-update', '--version'],
      base: {
        supportedModes: ['headless', 'protocol', 'interactive-pty'],
        structuredEvents: true,
        toolApprovalHandoff: false,
        resume: true,
        tokenUsage: 'unknown',
        supportsInterrupt: false,
        notes: [
          'streaming-json event schema not yet recorded locally — normalizer pass-through until a sanitized fixture is captured.',
          'Always pass --no-auto-update in scripted/ACP sessions.',
          'Never use --always-approve; route tool approvals through host-enforced policy.',
          'Sessions persist under ~/.grok/sessions (resume via --session-id/--resume).',
          `Docs: ${GROK_DOCS}`,
        ],
      },
    },
    host,
  );
}

export function normalizeGrokStreamLine(line: string, ctx: NormalizeContext): RunEventInput[] {
  if (!line.trim()) return [];
  const parsed = parseLine(line);
  const externalType = parsed.ok ? s(parsed.value.type) ?? s(parsed.value.event) ?? 'unknown' : 'non_json_line';
  return [makeEvent(ctx, 'grok', 'session.output_available', { externalType })];
}
