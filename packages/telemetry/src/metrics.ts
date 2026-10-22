import type { ProviderId, RunEvent } from '@chaosmos/contracts';
import { PROVIDER_IDS } from '@chaosmos/contracts';
import type { RunProjection } from '@chaosmos/orchestration';

/**
 * Event-derived KPIs (EVENTS_AND_WORKFLOWS.md §Analytics equations).
 * Every figure keeps the run ids behind it so the UI can drill down.
 */

export interface Kpis {
  windowLabel: string;
  active: { count: number; runIds: string[]; unknown: number; unknownRunIds: string[] };
  outcomes: {
    succeeded: number;
    failed: number;
    cancelled: number;
    terminal: number;
    /** succeeded / (succeeded + failed); cancelled excluded and reported separately. null when no base. */
    successRate: number | null;
    runIds: string[];
  };
  approvals: { pending: number; runIds: string[] };
  spend: {
    billed: number;
    estimated: number;
    unknownCount: number;
    observations: number;
    currency: string;
    simulatedOnly: boolean;
    runIds: string[];
  };
  simulatedRuns: number;
  totalRuns: number;
}

export function computeKpis(runs: readonly RunProjection[], windowLabel = 'all time'): Kpis {
  const active = runs.filter((r) => r.status === 'queued' || r.status === 'running' || r.status === 'waiting_for_approval');
  const unknown = runs.filter((r) => r.status === 'unknown');
  const succeeded = runs.filter((r) => r.status === 'succeeded');
  const failed = runs.filter((r) => r.status === 'failed');
  const cancelled = runs.filter((r) => r.status === 'cancelled');
  const base = succeeded.length + failed.length;
  const pendingApprovalRuns = runs.filter((r) => Object.values(r.approvals).some((a) => a.status === 'pending'));
  const pendingCount = runs.reduce((n, r) => n + Object.values(r.approvals).filter((a) => a.status === 'pending').length, 0);
  const costRuns = runs.filter((r) => r.cost.observations > 0);
  return {
    windowLabel,
    active: { count: active.length, runIds: active.map((r) => r.runId), unknown: unknown.length, unknownRunIds: unknown.map((r) => r.runId) },
    outcomes: {
      succeeded: succeeded.length,
      failed: failed.length,
      cancelled: cancelled.length,
      terminal: succeeded.length + failed.length + cancelled.length,
      successRate: base > 0 ? succeeded.length / base : null,
      runIds: [...succeeded, ...failed, ...cancelled].map((r) => r.runId),
    },
    approvals: { pending: pendingCount, runIds: pendingApprovalRuns.map((r) => r.runId) },
    spend: {
      billed: costRuns.reduce((n, r) => n + r.cost.billed, 0),
      estimated: costRuns.reduce((n, r) => n + r.cost.estimated, 0),
      unknownCount: costRuns.reduce((n, r) => n + r.cost.unknownCount, 0),
      observations: costRuns.reduce((n, r) => n + r.cost.observations, 0),
      currency: costRuns[0]?.cost.currency ?? 'USD',
      simulatedOnly: costRuns.length > 0 && costRuns.every((r) => r.simulated),
      runIds: costRuns.map((r) => r.runId),
    },
    simulatedRuns: runs.filter((r) => r.simulated).length,
    totalRuns: runs.length,
  };
}

export interface CostPoint {
  day: string; // YYYY-MM-DD (UTC)
  estimated: number;
  billed: number;
  unknownCount: number;
}

/** Daily cost series straight from cost.observed events, provenance preserved. */
export function costSeries(events: readonly RunEvent[], days: number, now = new Date()): CostPoint[] {
  const out = new Map<string, CostPoint>();
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    out.set(day, { day, estimated: 0, billed: 0, unknownCount: 0 });
  }
  for (const e of events) {
    if (e.type !== 'cost.observed') continue;
    const p = out.get(e.occurredAt.slice(0, 10));
    if (!p) continue;
    const amount = typeof e.payload.amount === 'number' ? e.payload.amount : undefined;
    const provenance = e.payload.provenance;
    if (amount === undefined || provenance === 'unknown') p.unknownCount += 1;
    else if (provenance === 'billed' && !e.simulated) p.billed += amount;
    else p.estimated += amount;
  }
  return [...out.values()];
}

export interface ProviderActivity {
  provider: ProviderId;
  steps: number;
  succeeded: number;
  failed: number;
  running: number;
  lastEventAt?: string;
  /** Step completions per bucket, oldest first — feeds the health sparkline. */
  spark: number[];
}

export function providerActivity(runs: readonly RunProjection[], buckets = 12, now = Date.now(), spanMs = 7 * 86_400_000): ProviderActivity[] {
  const start = now - spanMs;
  const size = spanMs / buckets;
  return PROVIDER_IDS.map((provider) => {
    const steps = runs.flatMap((r) => Object.values(r.steps)).filter((s) => s.provider === provider);
    const spark = new Array<number>(buckets).fill(0);
    let lastEventAt: string | undefined;
    for (const s of steps) {
      const t = s.endedAt ?? s.startedAt;
      if (t && (!lastEventAt || t > lastEventAt)) lastEventAt = t;
      if (!s.endedAt) continue;
      const idx = Math.floor((Date.parse(s.endedAt) - start) / size);
      if (idx >= 0 && idx < buckets) spark[idx] = (spark[idx] ?? 0) + 1;
    }
    return {
      provider,
      steps: steps.length,
      succeeded: steps.filter((s) => s.status === 'succeeded').length,
      failed: steps.filter((s) => s.status === 'failed' || s.status === 'lost').length,
      running: steps.filter((s) => s.status === 'running').length,
      lastEventAt,
      spark,
    };
  });
}

export function durationMs(run: RunProjection): number | null {
  if (!run.startedAt || !run.endedAt) return null;
  return Date.parse(run.endedAt) - Date.parse(run.startedAt);
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}
