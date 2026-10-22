export type Command =
  | { cmd: 'probe'; json: boolean }
  | { cmd: 'enroll'; ticket: string; name?: string }
  | { cmd: 'run'; execute: boolean }
  | { cmd: 'allow-project'; id: string; name: string; repo: string; remote?: string; root?: string; allowPush?: boolean }
  | { cmd: 'help'; error?: string };

export function parseArgs(argv: string[]): Command {
  const [cmd, ...rest] = argv;
  const flag = (name: string): string | undefined => {
    const i = rest.indexOf(`--${name}`);
    if (i === -1) {
      const inline = rest.find((a) => a.startsWith(`--${name}=`));
      return inline?.slice(name.length + 3);
    }
    const v = rest[i + 1];
    return v && !v.startsWith('--') ? v : undefined;
  };
  switch (cmd) {
    case 'probe':
      return { cmd: 'probe', json: rest.includes('--json') };
    case 'enroll': {
      const ticket = flag('ticket');
      if (!ticket) return { cmd: 'help', error: 'enroll requires --ticket <ticket>' };
      const name = flag('name');
      return name ? { cmd: 'enroll', ticket, name } : { cmd: 'enroll', ticket };
    }
    case 'run':
      return { cmd: 'run', execute: rest.includes('--execute') };
    case 'allow-project': {
      const id = flag('id');
      const name = flag('name');
      const repo = flag('repo');
      if (!id || !name || !repo) return { cmd: 'help', error: 'allow-project requires --id proj_… --name <label> --repo <path>' };
      const remote = flag('remote');
      const root = flag('root');
      const push = rest.includes('--allow-push') ? { allowPush: true } : rest.includes('--no-push') ? { allowPush: false } : {};
      return { cmd: 'allow-project', id, name, repo, ...(remote ? { remote } : {}), ...(root ? { root } : {}), ...push };
    }
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      return { cmd: 'help' };
    default:
      return { cmd: 'help', error: `Unknown command "${cmd}"` };
  }
}

export const USAGE = `chaosmos-host — Chaosmos host daemon

Usage:
  chaosmos-host probe [--json]                 Probe installed agent CLIs (read-only)
  chaosmos-host enroll --ticket <t> [--name n] Enroll this host with a one-time owner ticket
  chaosmos-host allow-project --id proj_x --name <label> --repo <path> [--remote <url>] [--root <dir>] [--allow-push|--no-push]
                                               Allowlist a git checkout inside the workspace root;
                                               --allow-push lets approved agent branches be pushed to --remote
  chaosmos-host run                            Heartbeat + capability reporting only
  chaosmos-host run --execute                  Also claim and run read-only jobs for allowlisted projects

Env: CHAOSMOS_API_URL (default http://127.0.0.1:4000), HEARTBEAT_INTERVAL_MS (default 10000)`;
