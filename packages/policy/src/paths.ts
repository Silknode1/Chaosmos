import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * Canonical path containment (SECURITY.md: host-side arbitrary path access).
 * Resolves symlinks on both sides, so a link inside the root that points
 * outside it is rejected.
 */
export type PathCheck = { ok: true; resolved: string } | { ok: false; reason: 'outside_root' | 'not_found' | 'invalid' };

export function resolveWithinRoot(root: string, candidate: string): PathCheck {
  if (!candidate || candidate.includes('\0')) return { ok: false, reason: 'invalid' };
  let realRoot: string;
  let realCandidate: string;
  try {
    realRoot = realpathSync(root);
    realCandidate = realpathSync(path.resolve(realRoot, candidate));
  } catch {
    return { ok: false, reason: 'not_found' };
  }
  const rel = path.relative(realRoot, realCandidate);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) return { ok: true, resolved: realCandidate };
  return { ok: false, reason: 'outside_root' };
}
