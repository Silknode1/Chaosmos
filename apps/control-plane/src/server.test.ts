import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDatabase, runEvents, type DbHandle } from '@chaosmos/db';
import { findRepoRoot } from './config';
import { seedDemo } from './seed';
import { buildServer, type BuiltServer } from './server';
import { EventBus } from './services/bus';
import { ingestEvents } from './services/ingest';
import { OutboxDispatcher } from './services/outbox';
import { prDescriptor } from './simulator/engine';

const TOKEN = 'test-owner-token-0123456789abcdef0123456789';
const auth = { authorization: `Bearer ${TOKEN}` };

let handle: DbHandle;
let built: BuiltServer;
let bus: EventBus;

const waitFor = async <T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 15_000): Promise<T> => {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
};

const getRun = async (id: string) => (await built.app.inject({ method: 'GET', url: `/api/v1/runs/${id}`, headers: auth })).json();

beforeAll(async () => {
  handle = await openDatabase({ dataDir: 'memory://' });
  bus = new EventBus();
  const outbox = new OutboxDispatcher(handle.db, bus);
  built = buildServer({ config: { ownerToken: TOKEN, demoMode: true, realExecutionEnabled: false, simSpeed: 40 }, db: handle.db, driver: handle.driver, bus, outbox });
  await seedDemo(handle.db, built.engine, built.ingestOpts);
  outbox.start(200);
});

afterAll(async () => {
  built.engine.shutdown();
  await built.app.close();
  await handle.close();
});

describe('authentication', () => {
  it('rejects missing and wrong owner tokens', async () => {
    expect((await built.app.inject({ method: 'GET', url: '/api/v1/runs' })).statusCode).toBe(401);
    expect((await built.app.inject({ method: 'GET', url: '/api/v1/runs', headers: { authorization: 'Bearer nope' } })).statusCode).toBe(401);
    expect((await built.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
  });
});

describe('seeded demo ledger', () => {
  it('imports the fixture verbatim: same ids, same 1..16 sequence, all simulated', async () => {
    const rows = await handle.db.select().from(runEvents).where(eq(runEvents.runId, 'run_demo_001'));
    const fixture = readFileSync(path.join(findRepoRoot(), 'fixtures/demo-events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    expect(rows.map((r) => [r.id, r.sequence])).toEqual(fixture.map((f: { id: string; sequence: number }) => [f.id, f.sequence]));
    expect(rows.every((r) => r.simulated)).toBe(true);
    const detail = await getRun('run_demo_001');
    expect(detail.run.status).toBe('cancelled');
  });

  it('overview returns simulated runs, pending approvals and hosts', async () => {
    const res = await built.app.inject({ method: 'GET', url: '/api/v1/overview?windowHours=240', headers: auth });
    const body = res.json();
    expect(res.statusCode).toBe(200);
    expect(body.runs.length).toBeGreaterThanOrEqual(17);
    expect(body.runs.every((r: { simulated: boolean }) => r.simulated)).toBe(true);
    expect(body.approvals.length).toBe(2);
    expect(body.hosts.map((h: { status: string }) => h.status)).toContain('simulated');
    expect(body.cursor).toBeGreaterThan(0);
  });

  it('afterSequence is exclusive', async () => {
    const res = (await built.app.inject({ method: 'GET', url: '/api/v1/runs/run_demo_001/events?afterSequence=14', headers: auth })).json();
    expect(res.events.map((e: { sequence: number }) => e.sequence)).toEqual([15, 16]);
  });
});

describe('ingest integrity', () => {
  it('a duplicated event id produces no second transition', async () => {
    const before = await getRun('run_sim_001');
    const replay = { id: 'evt_run_sim_001_closed_dupe', runId: 'run_sim_001', type: 'run.failed' as const, occurredAt: new Date().toISOString(), source: 'demo' as const, simulated: true, payload: {} };
    const [first] = await ingestEvents(handle.db, [replay], built.ingestOpts);
    const [second] = await ingestEvents(handle.db, [replay], built.ingestOpts);
    expect(first!.duplicate).toBe(false);
    expect(second!.duplicate).toBe(true);
    expect(second!.event.sequence).toBe(first!.event.sequence);
    expect((await getRun('run_sim_001')).run.lastSequence).toBe(before.run.lastSequence + 1);
  });

  it('refuses a simulated "billed" cost observation', async () => {
    await expect(
      ingestEvents(handle.db, [{ id: 'evt_bad_cost', runId: 'run_sim_002', type: 'cost.observed', occurredAt: new Date().toISOString(), source: 'demo', simulated: true, payload: { amount: 99, provenance: 'billed' } }], built.ingestOpts),
    ).rejects.toMatchObject({ code: 'simulated_cost_cannot_be_billed' });
  });

  it('refuses live adapter events while real execution is disabled', async () => {
    await expect(
      ingestEvents(handle.db, [{ id: 'evt_live', runId: 'run_sim_002', type: 'step.started', occurredAt: new Date().toISOString(), source: 'adapter', simulated: false, payload: {} }], built.ingestOpts),
    ).rejects.toMatchObject({ code: 'real_execution_disabled' });
  });
});

describe('missions', () => {
  it('rejects a live mission with explicit blockers', async () => {
    const res = await built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: { goal: 'Do a real thing please', projectId: 'proj_disposable_demo', executionMode: 'live' } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.details.blockers.length).toBeGreaterThan(0);
  });

  it('validates mission input', async () => {
    const res = await built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: { goal: 'x', projectId: 'proj_disposable_demo', executionMode: 'simulated' } });
    expect(res.statusCode).toBe(422);
  });

  it('runs a simulated mission to the approval gate, enforces the grant once, then succeeds', async () => {
    const created = await built.app.inject({
      method: 'POST',
      url: '/api/v1/missions',
      headers: { ...auth, 'idempotency-key': 'k-1' },
      payload: { goal: 'Add a guard to the checkout form', projectId: 'proj_disposable_demo', executionMode: 'simulated' },
    });
    expect(created.statusCode).toBe(201);
    const runId = created.json().run.id as string;
    const again = await built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: { ...auth, 'idempotency-key': 'k-1' }, payload: { goal: 'Add a guard to the checkout form', projectId: 'proj_disposable_demo', executionMode: 'simulated' } });
    expect(again.json().run.id).toBe(runId);

    const waiting = await waitFor(async () => {
      const d = await getRun(runId);
      return d.run.status === 'waiting_for_approval' ? d : null;
    });
    const approval = waiting.approvals[0];
    expect(approval.status).toBe('pending');
    expect(waiting.projection.steps.propose_pr).toBeUndefined();

    // Wrong hash → rejected and audited; the run stays blocked.
    const bad = await built.app.inject({ method: 'POST', url: `/api/v1/approvals/${approval.id}/decision`, headers: auth, payload: { decision: 'approve_once', argumentsHash: 'f'.repeat(64) } });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.code).toBe('hash_mismatch');

    const ok = await built.app.inject({ method: 'POST', url: `/api/v1/approvals/${approval.id}/decision`, headers: auth, payload: { decision: 'approve_once', argumentsHash: approval.argumentsHash } });
    expect(ok.statusCode).toBe(200);
    const twice = await built.app.inject({ method: 'POST', url: `/api/v1/approvals/${approval.id}/decision`, headers: auth, payload: { decision: 'approve_once', argumentsHash: approval.argumentsHash } });
    expect(twice.statusCode).toBe(409);

    const done = await waitFor(async () => {
      const d = await getRun(runId);
      return d.run.status === 'succeeded' ? d : null;
    });
    expect(done.projection.steps.propose_pr.status).toBe('succeeded');
    expect(done.artifacts.map((a: { name: string }) => a.name)).toContain('pr-proposal.md');

    // The grant was burned by the (simulated) host; a replay must fail.
    const ctx = { runId, goal: 'Add a guard to the checkout form', projectId: 'proj_disposable_demo' };
    expect(await built.approvalService.consumeGrant(approval.id, prDescriptor(ctx), 'host:test')).toEqual({ ok: false, reason: 'already_used' });
    const detail = (await built.app.inject({ method: 'GET', url: `/api/v1/approvals/${approval.id}`, headers: auth })).json();
    expect(detail.audit.map((a: { action: string; outcome: string }) => `${a.action}:${a.outcome}`)).toEqual(
      expect.arrayContaining(['approval.decide:denied', 'approval.decide:allowed', 'grant.consume:allowed', 'grant.consume:denied']),
    );
  });

  it('a denied approval cancels the run and the external write never starts', async () => {
    const created = await built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: { goal: 'Refactor the price formatter', projectId: 'proj_disposable_demo', executionMode: 'simulated' } });
    const runId = created.json().run.id as string;
    const waiting = await waitFor(async () => {
      const d = await getRun(runId);
      return d.run.status === 'waiting_for_approval' ? d : null;
    });
    const approval = waiting.approvals[0];
    await built.app.inject({ method: 'POST', url: `/api/v1/approvals/${approval.id}/decision`, headers: auth, payload: { decision: 'deny', argumentsHash: approval.argumentsHash, reason: 'not now' } });
    const done = await waitFor(async () => {
      const d = await getRun(runId);
      return d.run.status === 'cancelled' ? d : null;
    });
    expect(done.projection.steps.propose_pr).toBeUndefined();
    expect(await built.approvalService.consumeGrant(approval.id, prDescriptor({ runId, goal: 'Refactor the price formatter', projectId: 'proj_disposable_demo' }), 'host:test')).toEqual({ ok: false, reason: 'no_grant' });
  });

  it('approving operation A cannot authorize a changed operation B', async () => {
    const pending = (await built.app.inject({ method: 'GET', url: '/api/v1/approvals?status=pending', headers: auth })).json().approvals[0];
    await built.app.inject({ method: 'POST', url: `/api/v1/approvals/${pending.id}/decision`, headers: auth, payload: { decision: 'approve_once', argumentsHash: pending.argumentsHash } });
    const descriptor = pending.detail.descriptor;
    const changed = { ...descriptor, arguments: { ...descriptor.arguments, base: 'production' } };
    const res = await built.approvalService.consumeGrant(pending.id, changed, 'host:test');
    expect(res).toEqual({ ok: false, reason: 'operation_mismatch' });
  });

  it('a host disconnect leaves the run unknown, never succeeded', async () => {
    const created = await built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: { goal: 'Simulate a lost heartbeat', projectId: 'proj_disposable_demo', executionMode: 'simulated', scenario: 'host_disconnect' } });
    const runId = created.json().run.id as string;
    const d = await waitFor(async () => {
      const r = await getRun(runId);
      return r.run.status === 'unknown' ? r : null;
    });
    expect(Object.values(d.projection.steps as Record<string, { status: string }>).some((s) => s.status === 'unknown')).toBe(true);
    expect(d.run.endedAt).toBeUndefined();
  });
});

describe('host enrollment', () => {
  it('one-time tickets, credential-bound heartbeats, revocation', async () => {
    const t = (await built.app.inject({ method: 'POST', url: '/api/v1/hosts/enrollment-tickets', headers: auth })).json();
    const enrollBody = { ticket: t.ticket, name: 'test-mac', kind: 'mac', os: 'darwin', arch: 'arm64', daemonVersion: '0.1.0' };
    const enrolled = await built.app.inject({ method: 'POST', url: '/api/v1/hosts/enroll', payload: enrollBody });
    expect(enrolled.statusCode).toBe(201);
    const { hostId, credential } = enrolled.json();
    expect((await built.app.inject({ method: 'POST', url: '/api/v1/hosts/enroll', payload: enrollBody })).statusCode).toBe(401);

    const hb = { daemonVersion: '0.1.0', resources: { cpus: 10, memoryBytes: 1, loadAvg1m: 0.5 }, runningSteps: [], adapters: [] };
    expect((await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${hostId}/heartbeat`, headers: { authorization: 'Bearer wrong' }, payload: hb })).statusCode).toBe(401);
    expect((await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${hostId}/heartbeat`, headers: auth, payload: hb })).statusCode).toBe(401);
    const good = await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${hostId}/heartbeat`, headers: { authorization: `Bearer ${credential}` }, payload: hb });
    expect(good.json()).toEqual({ ok: true, status: 'online', cancelJobs: [], revokedJobs: [] });

    await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${hostId}/revoke`, headers: auth });
    expect((await built.app.inject({ method: 'POST', url: `/api/v1/hosts/${hostId}/heartbeat`, headers: { authorization: `Bearer ${credential}` }, payload: hb })).statusCode).toBe(401);
  });
});

describe('SSE stream', () => {
  it('replays strictly after the cursor, then tails live events without duplicates', async () => {
    await built.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = built.app.server.address() as AddressInfo;
    const overview = (await built.app.inject({ method: 'GET', url: '/api/v1/overview', headers: auth })).json();
    const start = overview.cursor - 3;
    const ac = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/stream?after=${start}`, { headers: auth, signal: ac.signal });
    const reader = res.body!.getReader();
    const seen: number[] = [];
    let buf = '';
    const created = built.app.inject({ method: 'POST', url: '/api/v1/missions', headers: auth, payload: { goal: 'Stream test mission here', projectId: 'proj_disposable_demo', executionMode: 'simulated' } });
    while (seen.length < 6) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += new TextDecoder().decode(value);
      for (const m of buf.matchAll(/^id: (\d+)$/gm)) {
        const n = Number(m[1]);
        if (!seen.includes(n)) seen.push(n);
      }
    }
    ac.abort();
    await created;
    expect(seen[0]).toBe(start + 1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(new Set(seen).size).toBe(seen.length);
  });
});
