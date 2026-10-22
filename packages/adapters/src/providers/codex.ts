import type { AdapterCapabilities } from '@chaosmos/contracts';
import type { HostContext } from '../types';
import { probeBinary, type AuthReading } from './common';

/**
 * Codex CLI adapter. Docs: https://developers.openai.com/codex/cli (install) and
 * https://developers.openai.com/codex/app-server (protocol).
 * Execution is not implemented yet: `codex exec --json` exists in 0.163.0's
 * --help, but its event shapes have not been recorded on this host.
 */

export const CODEX_DOCS = 'https://developers.openai.com/codex/app-server';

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
        tokenUsage: 'unknown',
        supportsInterrupt: false,
        notes: [
          'Headless `codex exec --json` and `codex app-server` exist in 0.163.0 --help; Chaosmos does not execute Codex yet.',
          'An API-key login bills per token to that key; a ChatGPT login draws on the plan.',
          `Docs: ${CODEX_DOCS}`,
        ],
      },
    },
    host,
  );
}
