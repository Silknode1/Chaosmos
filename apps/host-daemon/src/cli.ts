#!/usr/bin/env -S npx tsx
import path from 'node:path';
import { probeAllProviders } from '@chaosmos/adapters';
import type { AdapterCapabilities, JobSpec } from '@chaosmos/contracts';
import { PROVIDER_LABELS } from '@chaosmos/contracts';
import { parseArgs, USAGE } from './args';
import { loadConfig, type DaemonConfig } from './config';
import { credentialPath, describeCredential, loadCredential, saveCredential } from './credentials';
import { LEASE_LOST, runJob } from './executor/runner';
import { enroll, sendHeartbeat } from './heartbeat';
import { JobsClient } from './jobs-client';
import { advertisedProjects, allowProject, defaultWorkspaceRoot, loadPolicy, policyPath, savePolicy, setProjectChecks, setProviderEnabled, type HostPolicy } from './policy';

function table(caps: AdapterCapabilities[]): string {
  const rows = caps.map((c) => [PROVIDER_LABELS[c.provider], c.installed ? 'yes' : 'no', c.version ?? '—', c.authenticated + (c.authMethod && c.authMethod !== 'unknown' ? ` (${c.authMethod.replace('_', ' ')})` : ''), c.supportedModes.join(','), c.binaryPath ?? '—']);
  const header = ['Provider', 'Installed', 'Version', 'Auth', 'Modes', 'Binary'];
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const fmt = (r: string[]) => r.map((v, i) => v.padEnd(widths[i]!)).join('  ');
  return [fmt(header), widths.map((w) => '─'.repeat(w)).join('  '), ...rows.map(fmt)].join('\n');
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

const stamp = () => `[${new Date().toISOString()}]`;

interface ActiveJob {
  spec: JobSpec;
  abort: AbortController;
  done: Promise<unknown>;
}

async function runLoop(config: DaemonConfig, execute: boolean): Promise<number> {
  const cred = loadCredential(config.stateDir);
  if (!cred) {
    console.error(`Not enrolled: no credential at ${credentialPath(config.stateDir)}. Run \`chaosmos-host enroll --ticket <ticket>\` first.`);
    return 2;
  }
  let policy: HostPolicy | undefined;
  if (execute) {
    policy = loadPolicy(config.stateDir);
    if (!policy?.projects.length) {
      console.error(`--execute needs an allowlisted project in ${policyPath(config.stateDir)}. Run \`chaosmos-host allow-project …\` first.`);
      return 2;
    }
    console.log(`Execution ENABLED for ${policy.projects.map((p) => `${p.id}${p.allowPush ? ' (push after approval)' : ''}${p.checks ? ' (host checks)' : ''}`).join(', ')} inside ${policy.workspaceRoot}.`);
    console.log('The control plane must also run with ENABLE_REAL_EXECUTION=true. Stop with Ctrl-C; a running step is interrupted and reported as cancelled.');
  } else {
    console.log('Execution disabled: reporting health and capabilities only (start with `run --execute` to accept jobs).');
  }
  console.log(`Reporting as ${describeCredential(cred)}`);

  const stop = new AbortController();
  let active: ActiveJob | undefined;
  const onSignal = (sig: string) => {
    console.log(`\n${sig} received — stopping${active ? ` (interrupting ${active.spec.jobId})` : ''}.`);
    active?.abort.abort();
    stop.abort();
  };
  process.once('SIGINT', () => onSignal('SIGINT'));
  process.once('SIGTERM', () => onSignal('SIGTERM'));

  const client = new JobsClient(cred.apiUrl, cred.hostId, cred.credential);
  let adapters = await probeAllProviders();
  let lastProbe = Date.now();
  let lastClaim = 0;
  let backoffMs = 0;
  let lastStatus: string | undefined;

  const maybeClaim = async () => {
    if (!execute || !policy || active || stop.signal.aborted || Date.now() - lastClaim < 3000) return;
    lastClaim = Date.now();
    const found = (p: 'claude' | 'codex') => adapters.find((a) => a.provider === p && a.installed && a.binaryPath);
    const claude = found('claude');
    const codex = found('codex');
    if (!claude && !codex) return;
    const claimed = await client.claim().catch((e: unknown) => {
      console.warn(`${stamp()} claim failed: ${String(e)}`);
      return { job: null };
    });
    if (!claimed.job || !claimed.leaseToken) return;
    const spec = claimed.job;
    const abort = new AbortController();
    console.log(`${stamp()} claimed ${spec.jobId} — ${spec.label} for ${spec.runId} (${spec.provider})`);
    const deps = {
      client,
      policy,
      hostId: cred.hostId,
      ...(claude?.binaryPath ? { claudeBin: claude.binaryPath } : {}),
      ...(codex?.binaryPath ? { codexBin: codex.binaryPath } : {}),
      authMethods: { claude: claude?.authMethod, codex: codex?.authMethod },
      log: (m: string) => console.log(`${stamp()} ${m}`),
    };
    const done = runJob(spec, claimed.leaseToken, deps, abort.signal)
      .then((r) => console.log(`${stamp()} ${spec.jobId} finished: ${r.outcome}${r.reason ? ` — ${r.reason}` : ''}`))
      .finally(() => {
        if (active?.spec.jobId === spec.jobId) active = undefined;
      });
    active = { spec, abort, done };
  };

  while (!stop.signal.aborted) {
    if (Date.now() - lastProbe >= config.probeIntervalMs && !active) {
      adapters = await probeAllProviders();
      lastProbe = Date.now();
    }
    const result = await sendHeartbeat(cred.apiUrl, cred.hostId, cred.credential, adapters, fetch, {
      executionEnabled: execute,
      projects: execute ? advertisedProjects(policy) : [],
      runningSteps: active ? [active.spec.jobId] : [],
    });
    if (result.kind === 'ok') {
      if (backoffMs > 0) console.log('Control plane reachable again.');
      backoffMs = 0;
      if (result.status !== lastStatus) {
        console.log(`${stamp()} heartbeat ok — host status: ${result.status ?? 'unknown'}`);
        lastStatus = result.status;
      }
      if (active && result.revokedJobs.includes(active.spec.jobId)) {
        console.log(`${stamp()} lease for ${active.spec.jobId} is gone (control plane marked it unknown) — stopping`);
        active.abort.abort(LEASE_LOST);
      } else if (active && result.cancelJobs.includes(active.spec.jobId)) {
        console.log(`${stamp()} owner cancelled ${active.spec.jobId}`);
        active.abort.abort();
      }
      await maybeClaim();
    } else if (result.kind === 'auth') {
      console.error(`Heartbeat rejected (HTTP ${result.httpStatus}): ${result.message}. Credential revoked or invalid — re-enroll with a new ticket.`);
      active?.abort.abort();
      await active?.done;
      return 3;
    } else {
      backoffMs = Math.min(backoffMs ? backoffMs * 2 : 2000, 60_000);
      console.warn(`${stamp()} heartbeat failed: ${result.message} — retrying in ${Math.round(backoffMs / 1000)}s`);
    }
    await sleep(backoffMs || (active || !execute ? config.heartbeatIntervalMs : Math.min(config.heartbeatIntervalMs, 3000)), stop.signal);
  }
  await active?.done;
  return 0;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.cmd === 'help') {
    if (args.error) console.error(args.error);
    console.log(USAGE);
    return args.error ? 1 : 0;
  }
  if (args.cmd === 'probe') {
    const caps = await probeAllProviders();
    if (args.json) console.log(JSON.stringify(caps, null, 2));
    else console.log(`${table(caps)}\n\nAuth comes from each CLI's own status command where one exists; credential files are never read.`);
    return 0;
  }
  const config = loadConfig();
  if (args.cmd === 'allow-project') {
    const root = path.resolve(args.root ?? loadPolicy(config.stateDir)?.workspaceRoot ?? defaultWorkspaceRoot());
    const current = loadPolicy(config.stateDir);
    const next = allowProject(current && current.workspaceRoot === root ? current : current ? { ...current, workspaceRoot: root } : undefined, { id: args.id, name: args.name, repoPath: path.resolve(args.repo), ...(args.remote ? { remote: args.remote } : {}), ...(args.allowPush !== undefined ? { allowPush: args.allowPush } : {}) }, root);
    if (!current) next.providers.claude = { enabled: true, model: 'sonnet', effort: 'low', maxBudgetUsd: 0.5, maxTimeoutMinutes: 10, requireSubscription: true };
    const file = savePolicy(config.stateDir, next);
    console.log(`Allowlisted ${args.id} → ${next.projects.find((p) => p.id === args.id)?.repoPath}. Policy: ${file} (mode 0600).`);
    return 0;
  }
  if (args.cmd === 'enable-provider') {
    const current = loadPolicy(config.stateDir);
    if (!current) throw new Error(`No host policy at ${policyPath(config.stateDir)}; run allow-project first.`);
    const next = setProviderEnabled(current, args.provider, args.enabled, args.model);
    const file = savePolicy(config.stateDir, next);
    const p = next.providers[args.provider]!;
    console.log(`${args.provider} ${p.enabled ? 'enabled' : 'disabled'}${p.model ? ` (model ${p.model})` : ''}; subscription login required: ${p.requireSubscription}. Policy: ${file}. Restart \`run --execute\` to apply.`);
    return 0;
  }
  if (args.cmd === 'set-checks') {
    const current = loadPolicy(config.stateDir);
    if (!current) throw new Error(`No host policy at ${policyPath(config.stateDir)}; run allow-project first.`);
    const next = setProjectChecks(current, args.id, args.clear ? undefined : { setup: args.setup ? [args.setup] : [], test: [args.test!], timeoutMinutes: args.timeoutMinutes ?? 10 });
    const file = savePolicy(config.stateDir, next);
    console.log(args.clear ? `Checks cleared for ${args.id}.` : `Checks for ${args.id}: ${[...(args.setup ? [args.setup.join(' ')] : []), args.test!.join(' ')].join(' → ')}. Policy: ${file}.`);
    return 0;
  }
  if (args.cmd === 'enroll') {
    const existing = loadCredential(config.stateDir);
    if (existing) console.warn(`Replacing existing enrollment: ${describeCredential(existing)}`);
    const { hostId, credential } = await enroll(config.apiUrl, args.ticket, args.name);
    const file = saveCredential(config.stateDir, { hostId, credential, apiUrl: config.apiUrl, enrolledAt: new Date().toISOString() });
    console.log(`Enrolled as ${hostId}. Credential stored at ${file} (mode 0600).`);
    return 0;
  }
  return runLoop(config, args.execute);
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  },
);
