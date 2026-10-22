/**
 * Secret redaction for anything leaving a host (events, fixtures, logs).
 * Conservative: false positives are acceptable, leaks are not.
 */

export const REDACTED = '[REDACTED]';

const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{6,}/g,
  /sk-(?:proj-)?[A-Za-z0-9_-]{16,}/g,
  /xai-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

const KEY_LIKE = /(token|secret|password|passwd|api[_-]?key|apikey|credential|authorization|auth|cookie|session[_-]?key|private[_-]?key)/i;
const LONG_OPAQUE = /^(?:[A-Fa-f0-9]{32,}|[A-Za-z0-9+/_-]{32,}={0,2})$/;

export function redactString(value: string): string {
  let out = value;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (match, bearerPrefix?: string) => (typeof bearerPrefix === 'string' && /^Bearer/i.test(match) ? `${bearerPrefix}${REDACTED}` : REDACTED));
  }
  return out;
}

export function redact<T>(value: T, keyHint?: string): T {
  if (typeof value === 'string') {
    if (keyHint && KEY_LIKE.test(keyHint) && (LONG_OPAQUE.test(value) || value.length >= 12)) return REDACTED as unknown as T;
    return redactString(value) as unknown as T;
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, keyHint)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redact(v, k);
    return out as T;
  }
  return value;
}
