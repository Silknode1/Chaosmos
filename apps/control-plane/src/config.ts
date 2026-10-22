import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const EnvSchema = z.object({
  API_LISTEN_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().optional(),
  CHAOSMOS_DATA_DIR: z.string().optional(),
  DEMO_MODE: z.string().optional().transform((v) => v !== 'false'),
  ENABLE_REAL_EXECUTION: bool,
  SIM_SPEED: z.coerce.number().positive().default(1),
  CHAOSMOS_OWNER_TOKEN: z.string().min(32).optional(),
  APP_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export interface AppConfig {
  listenHost: string;
  port: number;
  databaseUrl?: string;
  dataDir: string;
  demoMode: boolean;
  realExecutionEnabled: boolean;
  simSpeed: number;
  ownerToken: string;
  logLevel: string;
}

/** Repo root = nearest ancestor whose package.json is named "chaosmos". */
export function findRepoRoot(start = path.dirname(fileURLToPath(import.meta.url))): string {
  let dir = start;
  for (;;) {
    const pkg = path.join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, 'utf8')).name === 'chaosmos') return dir;
      } catch {
        /* keep walking */
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

/**
 * Owner token for the single-owner v0. Generated once into local-run-data
 * (gitignored, mode 0600). The browser never sees it: the Next.js server
 * proxies /api/* and attaches it server-side.
 */
export function loadOrCreateOwnerToken(runDataDir: string, fromEnv?: string): string {
  if (fromEnv) return fromEnv;
  const file = path.join(runDataDir, 'owner-token');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(runDataDir, { recursive: true });
  const token = randomBytes(32).toString('base64url');
  writeFileSync(file, token, { mode: 0o600 });
  chmodSync(file, 0o600);
  return token;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = EnvSchema.parse(env);
  const root = findRepoRoot();
  const runData = path.join(root, 'local-run-data');
  return {
    listenHost: e.API_LISTEN_HOST,
    port: e.API_PORT,
    databaseUrl: e.DATABASE_URL,
    dataDir: e.CHAOSMOS_DATA_DIR ?? path.join(runData, 'control-plane-db'),
    demoMode: e.DEMO_MODE,
    realExecutionEnabled: e.ENABLE_REAL_EXECUTION,
    simSpeed: e.SIM_SPEED,
    ownerToken: loadOrCreateOwnerToken(runData, e.CHAOSMOS_OWNER_TOKEN),
    logLevel: e.APP_LOG_LEVEL,
  };
}
