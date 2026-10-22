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

/**
 * Validate the repo-relative paths a write step changed against the mission's
 * allowed prefixes. Prefixes ending in "/" match directories; others match an
 * exact file. Symlinks are always rejected (they can point outside the root).
 */
export interface ChangedPath {
  path: string;
  /** git mode of the new blob, e.g. 100644, 100755, 120000 (symlink); 000000 for deletions. */
  mode: string;
}

export function normalizeAllowedPaths(allowed: readonly string[]): { ok: true; prefixes: string[] } | { ok: false; reason: string } {
  const prefixes: string[] = [];
  for (const raw of allowed) {
    const p = raw.trim().replace(/^\.\//, '');
    if (!p || p.startsWith('/') || p.includes('\0') || p.split('/').includes('..') || p === '.git' || p.startsWith('.git/')) return { ok: false, reason: `Allowed path "${raw}" is not a safe repo-relative path` };
    prefixes.push(p);
  }
  return prefixes.length ? { ok: true, prefixes } : { ok: false, reason: 'A write step needs at least one allowed path' };
}

export function checkChangedPaths(changed: readonly ChangedPath[], allowed: readonly string[]): { ok: true } | { ok: false; violations: string[] } {
  const norm = normalizeAllowedPaths(allowed);
  if (!norm.ok) return { ok: false, violations: [norm.reason] };
  const violations: string[] = [];
  for (const c of changed) {
    if (c.mode === '120000') violations.push(`${c.path} (symlink)`);
    else if (c.path.split('/').includes('..') || c.path.startsWith('/')) violations.push(`${c.path} (unsafe path)`);
    else if (!norm.prefixes.some((p) => (p.endsWith('/') ? c.path.startsWith(p) : c.path === p || c.path.startsWith(`${p}/`)))) violations.push(c.path);
  }
  return violations.length ? { ok: false, violations } : { ok: true };
}
