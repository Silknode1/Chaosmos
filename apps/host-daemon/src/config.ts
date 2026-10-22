import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DAEMON_VERSION = '0.2.0';

/** Walk up from `start` to the directory whose package.json is the "chaosmos" root. */
export function findRepoRoot(start: string = path.dirname(fileURLToPath(import.meta.url))): string {
  let dir = path.resolve(start);
  for (;;) {
    const pkg = path.join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, 'utf8')) as { name?: string }).name === 'chaosmos') return dir;
      } catch {
        // keep walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Could not locate the chaosmos repository root');
    dir = parent;
  }
}

export interface DaemonConfig {
  apiUrl: string;
  stateDir: string;
  heartbeatIntervalMs: number;
  probeIntervalMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): DaemonConfig {
  const apiUrl = (env.CHAOSMOS_API_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
  const interval = Number(env.HEARTBEAT_INTERVAL_MS ?? 10_000);
  return {
    apiUrl,
    stateDir: env.CHAOSMOS_HOST_STATE_DIR ?? path.join(findRepoRoot(), 'local-run-data', 'host-daemon'),
    heartbeatIntervalMs: Number.isFinite(interval) && interval >= 1000 ? interval : 10_000,
    probeIntervalMs: 5 * 60_000,
  };
}
