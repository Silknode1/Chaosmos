import { z } from 'zod';

export const PROVIDER_IDS = ['claude', 'codex', 'gemini', 'grok'] as const;
export const ProviderIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: 'Claude Code',
  codex: 'Codex CLI',
  gemini: 'Gemini CLI',
  grok: 'Grok CLI',
};

export const AdapterModeSchema = z.enum(['interactive-pty', 'headless', 'sdk', 'protocol']);
export type AdapterMode = z.infer<typeof AdapterModeSchema>;

/**
 * Capability record produced by a host-side probe. Anything not measured stays
 * `unknown` — the UI gates features on these flags rather than assuming parity.
 */
export const AdapterCapabilitiesSchema = z.object({
  provider: ProviderIdSchema,
  installed: z.boolean(),
  binaryPath: z.string().optional(),
  version: z.string().optional(),
  authenticated: z.enum(['ready', 'missing', 'unknown']),
  /** Which credential the CLI reports using — decides whether runs draw on a plan or bill an API key. */
  authMethod: z.enum(['subscription', 'api_key', 'unknown']).optional(),
  supportedModes: z.array(AdapterModeSchema),
  structuredEvents: z.boolean(),
  toolApprovalHandoff: z.boolean(),
  resume: z.boolean(),
  tokenUsage: z.enum(['actual', 'estimated', 'none', 'unknown']),
  supportsInterrupt: z.boolean(),
  probedAt: z.string().datetime({ offset: true }),
  probeMethod: z.string(),
  notes: z.array(z.string()).default([]),
});
export type AdapterCapabilities = z.infer<typeof AdapterCapabilitiesSchema>;
