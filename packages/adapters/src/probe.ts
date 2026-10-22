import { execFile } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Read-only binary discovery. `findOnPath` never executes anything; only
 * `probeVersion` runs a process, with a minimal environment (PATH, HOME) so no
 * provider tokens or API keys from the caller's env leak into the child.
 */

export function defaultExtraBinDirs(): string[] {
  return [path.join(os.homedir(), '.grok', 'bin')];
}

export function findOnPath(bin: string, opts: { pathEnv?: string; extraDirs?: string[] } = {}): string | undefined {
  if (!/^[A-Za-z0-9._-]+$/.test(bin)) return undefined;
  const dirs = [...(opts.pathEnv ?? process.env.PATH ?? '').split(path.delimiter), ...(opts.extraDirs ?? defaultExtraBinDirs())].filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, bin);
    try {
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return undefined;
}

/** First semver-ish token (e.g. "2.1.306 (Claude Code)" → "2.1.306"). */
export function parseVersion(output: string): string | undefined {
  const m = output.match(/\bv?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return m?.[1];
}

export interface VersionProbeResult {
  ok: boolean;
  version?: string;
  /** First line of output, truncated — never the full output. */
  firstLine?: string;
  error?: string;
}

/** USER/LOGNAME are needed for macOS Keychain lookups (e.g. `claude auth status`); neither is a secret. */
export function minimalEnv(): NodeJS.ProcessEnv {
  const user = os.userInfo().username;
  return { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: os.homedir(), USER: user, LOGNAME: user };
}

/** Run a read-only status command (minimal env, bounded output) and return its exit code and output. */
export function runStatusCommand(binPath: string, args: string[], timeoutMs = 5000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    execFile(binPath, args, { timeout: timeoutMs, env: minimalEnv(), maxBuffer: 64 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const code = err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : null) : 0;
      resolve({ code, out: `${stdout ?? ''}\n${stderr ?? ''}` });
    });
  });
}

export function probeVersion(binPath: string, args: string[], timeoutMs = 5000): Promise<VersionProbeResult> {
  return new Promise((resolve) => {
    execFile(binPath, args, { timeout: timeoutMs, env: minimalEnv(), maxBuffer: 64 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const out = `${stdout ?? ''}\n${stderr ?? ''}`.trim();
      const firstLine = out.split('\n')[0]?.slice(0, 160);
      const version = parseVersion(out);
      if (err && !version) {
        resolve({ ok: false, firstLine, error: (err as NodeJS.ErrnoException).code === 'ETIMEDOUT' || err.killed ? 'timeout' : err.message.slice(0, 160) });
        return;
      }
      resolve({ ok: !!version, version, firstLine });
    });
  });
}
