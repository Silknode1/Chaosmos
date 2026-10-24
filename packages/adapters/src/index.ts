import type { AdapterCapabilities, ProviderId } from '@chaosmos/contracts';
import { CLAUDE_DOCS, probeClaude } from './providers/claude';
import { CODEX_DOCS, probeCodex } from './providers/codex';
import { GEMINI_DOCS, probeGemini } from './providers/gemini';
import { GROK_DOCS, probeGrok } from './providers/grok';
import type { HostContext } from './types';

export * from './types';
export * from './probe';
export * from './redact';
export { makeEvent, parseLine } from './providers/common';
export { probeClaude, normalizeClaudeStreamLine, claudeResultOf, parseClaudeAuthStatus, CLAUDE_DOCS } from './providers/claude';
export { probeGrok, normalizeGrokStreamLine, GROK_DOCS } from './providers/grok';
export { probeGemini, normalizeGeminiStreamLine, parseGeminiSettings, GEMINI_DOCS } from './providers/gemini';
export { probeCodex, parseCodexLoginStatus, normalizeCodexJsonLine, createCodexResultTracker, CODEX_DOCS } from './providers/codex';

export const ADAPTER_DOCS: Record<ProviderId, string> = {
  claude: CLAUDE_DOCS,
  codex: CODEX_DOCS,
  gemini: GEMINI_DOCS,
  grok: GROK_DOCS,
};

/** Probe all four providers in parallel. Read-only; never starts a session. */
export function probeAllProviders(host?: Partial<HostContext>): Promise<AdapterCapabilities[]> {
  return Promise.all([probeClaude(host), probeCodex(host), probeGemini(host), probeGrok(host)]);
}
