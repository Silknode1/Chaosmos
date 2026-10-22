import type { AdapterCapabilities, ProviderId, RunEventInput, RunEventType } from '@chaosmos/contracts';
import { findOnPath, probeVersion, runStatusCommand } from '../probe';
import { redact } from '../redact';
import type { HostContext, NormalizeContext } from '../types';

export function makeEvent(
  ctx: NormalizeContext,
  provider: ProviderId,
  type: RunEventType,
  payload: Record<string, unknown>,
): RunEventInput {
  const n = ctx.counter.next++;
  const ev: RunEventInput = {
    id: `${ctx.idPrefix}_${n}`,
    runId: ctx.runId,
    type,
    occurredAt: ctx.now ? ctx.now() : new Date().toISOString(),
    source: 'adapter',
    simulated: ctx.simulated,
    provider,
    payload: redact(payload),
  };
  if (ctx.stepRunId) ev.stepRunId = ctx.stepRunId;
  if (ctx.hostId) ev.hostId = ctx.hostId;
  if (ctx.sessionId) ev.sessionId = ctx.sessionId;
  if (ctx.correlationId) ev.correlationId = ctx.correlationId;
  return ev;
}

/** Parse one NDJSON line; non-JSON lines are surfaced as a typed marker, never as text. */
export function parseLine(line: string): { ok: true; value: Record<string, unknown> } | { ok: false } {
  const trimmed = line.trim();
  if (!trimmed) return { ok: false };
  try {
    const value = JSON.parse(trimmed) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return { ok: true, value: value as Record<string, unknown> };
  } catch {
    // fallthrough
  }
  return { ok: false };
}

export const s = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);
export const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export type AuthReading = Pick<AdapterCapabilities, 'authenticated' | 'authMethod'>;

export interface BinaryProbeSpec {
  provider: ProviderId;
  bin: string;
  versionArgs: string[];
  base: Omit<AdapterCapabilities, 'provider' | 'installed' | 'binaryPath' | 'version' | 'probedAt' | 'probeMethod' | 'authenticated' | 'authMethod'>;
  /**
   * Optional read-only status command the CLI itself provides (e.g. `claude auth
   * status`). Only the parsed readiness/method is kept — never the output, which
   * may name the account.
   */
  auth?: { args: string[]; parse: (out: string, code: number | null) => AuthReading };
}

/**
 * Shared probe: PATH lookup (no exec), then a read-only version command with
 * minimal env, then the CLI's own auth-status command when one exists.
 * Credential files are never read by Chaosmos.
 */
export async function probeBinary(spec: BinaryProbeSpec, host?: Partial<HostContext>): Promise<AdapterCapabilities> {
  const probedAt = new Date().toISOString();
  const binaryPath = findOnPath(spec.bin, { extraDirs: host?.extraBinDirs });
  if (!binaryPath) {
    return {
      provider: spec.provider,
      installed: false,
      authenticated: 'unknown',
      ...spec.base,
      probedAt,
      probeMethod: `PATH lookup for "${spec.bin}" (not found; nothing executed)`,
      notes: [...spec.base.notes],
    };
  }
  const timeout = host?.probeTimeoutMs ?? 5000;
  const result = await probeVersion(binaryPath, spec.versionArgs, timeout);
  const notes = [...spec.base.notes];
  if (!result.ok) notes.push(`Version probe failed: ${result.error ?? 'no version in output'}`);
  let auth: AuthReading = { authenticated: 'unknown' };
  if (spec.auth) {
    const status = await runStatusCommand(binaryPath, spec.auth.args, timeout);
    auth = spec.auth.parse(status.out, status.code);
  }
  const authNote = spec.auth ? `auth via \`${spec.bin} ${spec.auth.args.join(' ')}\` (readiness and method only)` : 'auth state not inspected';
  return {
    provider: spec.provider,
    installed: true,
    binaryPath,
    ...(result.version ? { version: result.version } : {}),
    ...auth,
    ...spec.base,
    probedAt,
    probeMethod: `PATH lookup + \`${spec.bin} ${spec.versionArgs.join(' ')}\` (minimal env, ${timeout}ms timeout); ${authNote}`,
    notes,
  };
}
