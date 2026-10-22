'use client';

import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { PROVIDER_IDS } from '@chaosmos/contracts';
import { computeKpis, durationMs, percentile, providerActivity } from '@chaosmos/telemetry';
import { duration, money, pct } from '@/lib/format';
import { PROVIDER_META } from '@/lib/providers';
import { useLive } from '@/lib/live-store';
import { Button, Card, CardHeader, PageHeader, ProviderMark, SimBadge } from '@/components/ui/primitives';
import { CostPulseCard } from '@/components/overview/panels';

const OUTCOME_COLORS = { succeeded: '#2ccfaf', failed: '#f16c81', cancelled: '#93a4be', unknown: '#5d6d89', active: '#26bce3' } as const;

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AnalyticsView() {
  const { runs, costEvents, windowHours } = useLive();
  const list = useMemo(() => Object.values(runs), [runs]);
  const kpis = useMemo(() => computeKpis(list, `${Math.round(windowHours / 24)}d`), [list, windowHours]);
  const durations = list.map(durationMs).filter((d): d is number => d !== null);
  const waits = list.flatMap((r) => Object.values(r.approvals).filter((a) => a.decidedAt).map((a) => Date.parse(a.decidedAt!) - Date.parse(a.requestedAt)));
  const activity = useMemo(() => providerActivity(list), [list]);
  const days = Math.max(1, Math.round(windowHours / 24));
  const perDay = useMemo(() => {
    const end = new Date();
    const out = Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - (days - 1 - i)));
      return { day: d.toISOString().slice(0, 10), succeeded: 0, failed: 0, cancelled: 0, unknown: 0, active: 0 };
    });
    for (const r of list) {
      const p = out.find((x) => x.day === (r.createdAt ?? '').slice(0, 10));
      if (!p) continue;
      if (r.status === 'succeeded' || r.status === 'failed' || r.status === 'cancelled' || r.status === 'unknown') p[r.status] += 1;
      else p.active += 1;
    }
    return out;
  }, [list, days]);
  const maxDay = Math.max(1, ...perDay.map((d) => d.succeeded + d.failed + d.cancelled + d.unknown + d.active));
  const allSim = list.length > 0 && list.every((r) => r.simulated);

  const exportJson = () => download(`chaosmos-runs-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), simulated: allSim, kpis, runs: list }, null, 2), 'application/json');
  const exportCsv = () => {
    const rows = [['runId', 'status', 'simulated', 'createdAt', 'durationMs', 'estimatedCostUsd', 'unknownCostObservations', 'testsPassed', 'testsTotal', 'goal']];
    for (const r of list) rows.push([r.runId, r.status, String(r.simulated), r.createdAt ?? '', String(durationMs(r) ?? ''), r.cost.estimated.toFixed(4), String(r.cost.unknownCount), String(r.tests?.passed ?? ''), String(r.tests?.total ?? ''), JSON.stringify(r.goal ?? '')]);
    download(`chaosmos-runs-${new Date().toISOString().slice(0, 10)}.csv`, rows.map((r) => r.join(',')).join('\n'), 'text/csv');
  };

  const stats: [string, string, string][] = [
    ['Success rate', pct(kpis.outcomes.successRate), `${kpis.outcomes.succeeded}/${kpis.outcomes.succeeded + kpis.outcomes.failed} · cancelled excluded`],
    ['p50 run duration', duration(percentile(durations, 50)), `${durations.length} finished runs`],
    ['p95 run duration', duration(percentile(durations, 95)), 'started → ended'],
    ['p50 approval wait', duration(percentile(waits, 50)), `${waits.length} decisions`],
    ['Est. spend', kpis.spend.observations ? money(kpis.spend.estimated) : '—', `billed ${kpis.spend.billed ? money(kpis.spend.billed) : 'none'} · ${kpis.spend.unknownCount} unknown`],
  ];

  return (
    <>
      <PageHeader
        title="Analytics"
        sub="Every figure is derived from the persisted event ledger with its denominator. No opaque quality scores; unknown cost is never summed as zero."
        eyebrow={allSim ? <SimBadge>Derived from simulated runs</SimBadge> : null}
        right={
          <>
            <Button variant="outline" size="sm" onClick={exportJson}>
              <Download size={14} /> JSON
            </Button>
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download size={14} /> CSV
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stats.map(([k, v, f]) => (
          <Card key={k} className="px-4 py-3.5">
            <div className="text-[12px] text-muted">{k}</div>
            <div className="tabular mt-1 text-[24px] font-semibold text-ink">{v}</div>
            <div className="mt-0.5 truncate text-[11px] text-faint">{f}</div>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Runs per day by outcome" sub={`Last ${days} days · by creation date (UTC)`} />
          <div className="flex h-[220px] items-end gap-2 px-5 pb-2">
            {perDay.map((d) => {
              const total = d.succeeded + d.failed + d.cancelled + d.unknown + d.active;
              return (
                <div key={d.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${d.day}: ${total} runs — ${d.succeeded} succeeded, ${d.failed} failed, ${d.cancelled} cancelled, ${d.unknown} unknown, ${d.active} active`}>
                  <span className="tabular text-[10.5px] text-muted">{total || ''}</span>
                  <div className="flex w-full max-w-[44px] flex-col-reverse overflow-hidden rounded-md" style={{ height: `${(total / maxDay) * 170}px` }}>
                    {(Object.keys(OUTCOME_COLORS) as (keyof typeof OUTCOME_COLORS)[]).map((k) => (d[k] ? <div key={k} style={{ flex: d[k], background: OUTCOME_COLORS[k], opacity: 0.85 }} /> : null))}
                  </div>
                  <span className="text-[10px] text-faint">{new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-4 px-5 pb-4 text-[11.5px] text-muted">
            {Object.entries(OUTCOME_COLORS).map(([k, c]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} /> {k}
              </span>
            ))}
          </div>
        </Card>
        <CostPulseCard events={costEvents} days={Math.min(30, days)} />
        <Card className="xl:col-span-2">
          <CardHeader title="Provider utilization" sub="Steps executed per provider (simulated runs) · readiness lives on Fleet" />
          <div className="grid grid-cols-1 gap-3 px-5 pb-5 md:grid-cols-2 xl:grid-cols-4">
            {PROVIDER_IDS.map((p) => {
              const a = activity.find((x) => x.provider === p)!;
              const max = Math.max(1, ...activity.map((x) => x.steps));
              return (
                <div key={p} className="rounded-xl border border-line-soft bg-inset/50 p-4">
                  <div className="flex items-center gap-2">
                    <ProviderMark provider={p} size={22} />
                    <span className="text-[13px] text-ink">{PROVIDER_META[p].label}</span>
                  </div>
                  <div className="tabular mt-3 text-[22px] font-semibold text-ink">{a.steps} <span className="text-[12px] font-normal text-muted">steps</span></div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/5">
                    <div className="h-full rounded-full" style={{ width: `${(a.steps / max) * 100}%`, background: PROVIDER_META[p].color }} />
                  </div>
                  <div className="mt-2 text-[11px] text-muted">
                    {a.succeeded} succeeded · {a.failed} failed/lost · {a.running} running
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}
