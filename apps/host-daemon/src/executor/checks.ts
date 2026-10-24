import { spawn } from 'node:child_process';
import { childEnv } from './env';

/**
 * Host-run checks on an agent branch. The commands come only from the owner's
 * host policy — never from the mission, the plan or the agent — and run as
 * argv (no shell) with the allowlisted environment. This is NOT a sandbox:
 * the repository's own test code runs with the owner's user permissions,
 * which is why checks are opt-in per project.
 */

export interface CheckCommandResult {
  argv: string[];
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
}

export interface ChecksResult {
  status: 'passed' | 'failed' | 'timed_out' | 'error';
  durationMs: number;
  commands: CheckCommandResult[];
  /** Combined stdout/stderr, newest output kept when it exceeds the cap. */
  log: string;
}

const OUTPUT_CAP = 48 * 1024;

export async function runChecks(opts: { cwd: string; setup?: string[][]; test: string[][]; timeoutMs: number; signal?: AbortSignal; killGraceMs?: number }): Promise<ChecksResult> {
  const started = Date.now();
  const deadline = started + opts.timeoutMs;
  const commands: CheckCommandResult[] = [];
  let log = '';
  const append = (text: string) => {
    log += text;
    if (log.length > OUTPUT_CAP * 2) log = log.slice(-OUTPUT_CAP);
  };
  for (const argv of [...(opts.setup ?? []), ...opts.test]) {
    append(`$ ${argv.join(' ')}\n`);
    const r = await runOne(argv, opts.cwd, Math.max(1000, deadline - Date.now()), append, opts.signal, opts.killGraceMs ?? 5000);
    commands.push(r.result);
    if (r.error) {
      append(`\n[host] could not start: ${r.error}\n`);
      return { status: 'error', durationMs: Date.now() - started, commands, log: tail(log) };
    }
    append(`\n[host] exit ${r.result.exitCode ?? 'signal'} after ${(r.result.durationMs / 1000).toFixed(1)} s\n\n`);
    if (r.result.timedOut) return { status: 'timed_out', durationMs: Date.now() - started, commands, log: tail(log) };
    if (r.result.exitCode !== 0) return { status: 'failed', durationMs: Date.now() - started, commands, log: tail(log) };
  }
  return { status: 'passed', durationMs: Date.now() - started, commands, log: tail(log) };
}

function runOne(argv: string[], cwd: string, timeoutMs: number, append: (s: string) => void, signal: AbortSignal | undefined, graceMs: number): Promise<{ result: CheckCommandResult; error?: string }> {
  const started = Date.now();
  return new Promise((resolve) => {
    // Own process group, so a test runner's workers are stopped with it.
    const child = spawn(argv[0]!, argv.slice(1), { cwd, env: { ...childEnv(), CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let timedOut = false;
    const killGroup = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig);
      } catch {
        /* already gone */
      }
    };
    const stop = () => {
      killGroup('SIGTERM');
      setTimeout(() => killGroup('SIGKILL'), graceMs).unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (c: Buffer) => append(c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => append(c.toString('utf8')));
    const done = (exitCode: number | null, error?: string) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      resolve({ result: { argv, exitCode, timedOut, durationMs: Date.now() - started }, ...(error ? { error } : {}) });
    };
    child.once('error', (e) => done(null, e.message));
    child.once('close', (code) => done(code));
  });
}

function tail(text: string): string {
  return text.length > OUTPUT_CAP ? `[host: earlier output omitted]\n${text.slice(-OUTPUT_CAP)}` : text;
}
