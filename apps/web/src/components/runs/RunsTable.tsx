'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo } from 'react';
import { Filter, ListTree, Search, X } from 'lucide-react';
import type { ProviderId } from '@chaosmos/contracts';
import type { RunSummary } from '@/lib/api';
import { duration, money, relTime } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import { Button, Card, cx, EmptyState, LiveBadge, PageHeader, ProviderMark, SimBadge, StatusChip } from '@/components/ui/primitives';

const STATUS_FILTERS = [
  { value: '', label: 'All' },
  { value: 'queued,running,waiting_for_approval,unknown', label: 'Active' },
  { value: 'waiting_for_approval', label: 'Needs approval' },
  { value: 'succeeded', label: 'Succeeded' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'unknown', label: 'Unknown' },
  { value: 'succeeded,failed,cancelled', label: 'Finished' },
];

export function runProviders(r: RunSummary): ProviderId[] {
  return [...new Set(Object.values(r.steps).map((s) => s.provider).filter((p): p is ProviderId => !!p))];
}

export function RunsTable({ title = 'Runs', sub, historyMode = false }: { title?: string; sub?: string; historyMode?: boolean }) {
  const { runs, connection } = useLive();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status = params.get('status') ?? (historyMode ? 'succeeded,failed,cancelled' : '');
  const q = params.get('q') ?? '';
  const ids = params.get('ids');
  const from = params.get('from');
  const provider = params.get('provider') ?? '';

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (!v) next.delete(k);
    else next.set(k, v);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const list = useMemo(() => {
    const idSet = ids ? new Set(ids.split(',')) : null;
    const statuses = status ? new Set(status.split(',')) : null;
    const needle = q.trim().toLowerCase();
    return Object.values(runs)
      .filter((r) => (!idSet || idSet.has(r.runId)) && (!statuses || statuses.has(r.status)))
      .filter((r) => !needle || `${r.goal} ${r.runId}`.toLowerCase().includes(needle))
      .filter((r) => !provider || runProviders(r).includes(provider as ProviderId))
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [runs, ids, status, q, provider]);

  return (
    <>
      <PageHeader title={title} sub={sub ?? 'Every run has a stable URL, a durable event ledger and replay. Filters persist in the address bar.'} right={<Button variant="primary" href="/missions/new">New mission</Button>} />
      {ids ? (
        <div className="mb-3 flex items-center gap-3 rounded-xl border border-telemetry/30 bg-telemetry/[0.06] px-4 py-2.5 text-[12.5px]">
          <Filter size={14} className="text-telemetry" />
          <span className="text-ink">
            Drill-down: <span className="text-muted">{from || 'selected records'}</span> · {ids.split(',').length} runs
          </span>
          <button onClick={() => (set('ids', null), set('from', null))} className="focus-ring ml-auto flex items-center gap-1 text-muted hover:text-ink">
            <X size={13} /> Clear
          </button>
        </div>
      ) : null}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line-soft p-3">
          <div className="relative">
            <Search size={14} className="absolute top-2.5 left-2.5 text-faint" />
            <input value={q} onChange={(e) => set('q', e.target.value || null)} placeholder="Search goal or run id" aria-label="Search runs" className="focus-ring h-9 w-[230px] rounded-lg border border-line-soft bg-inset/60 pr-3 pl-8 text-[13px] text-ink placeholder:text-faint" />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Status filter">
            {STATUS_FILTERS.map((f) => (
              <button key={f.label} onClick={() => set('status', f.value || null)} aria-pressed={status === f.value} className={cx('focus-ring h-8 rounded-lg px-2.5 text-[12px]', status === f.value ? 'bg-raised text-ink ring-1 ring-primary/40' : 'text-muted hover:bg-white/5 hover:text-ink')}>
                {f.label}
              </button>
            ))}
          </div>
          <select value={provider} onChange={(e) => set('provider', e.target.value || null)} aria-label="Provider filter" className="focus-ring ml-auto h-9 rounded-lg border border-line-soft bg-inset/60 px-2 text-[12.5px] text-ink">
            <option value="">Any provider</option>
            <option value="claude">Claude Code</option>
            <option value="codex">Codex CLI</option>
            <option value="gemini">Gemini CLI</option>
            <option value="grok">Grok CLI</option>
          </select>
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<ListTree size={22} />} title={connection === 'loading' ? 'Loading runs…' : 'No runs match'} body="Adjust the filters, or start a simulated mission to see the full lifecycle." action={<Button variant="outline" href="/missions/new">Create a demo mission</Button>} />
        ) : (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-line-soft text-[11px] tracking-[0.06em] text-faint uppercase">
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-2 py-2.5 font-medium">Goal</th>
                  <th className="px-2 py-2.5 font-medium">Agents</th>
                  <th className="px-2 py-2.5 font-medium">Created</th>
                  <th className="px-2 py-2.5 font-medium">Duration</th>
                  <th className="px-2 py-2.5 font-medium">Tests</th>
                  <th className="px-2 py-2.5 text-right font-medium">Est. cost</th>
                  <th className="px-4 py-2.5 text-right font-medium">{historyMode ? 'Replay' : ''}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.runId} className="group border-b border-line-soft/60 last:border-0 hover:bg-white/[0.025]">
                    <td className="px-4 py-2.5">
                      <StatusChip status={r.status} size="xs" />
                    </td>
                    <td className="max-w-[380px] px-2 py-2.5">
                      <Link href={`/runs/${r.runId}`} className="focus-ring block truncate text-ink hover:text-lavender">
                        {r.goal || r.runId}
                      </Link>
                      <span className="flex items-center gap-2 font-mono text-[10.5px] text-faint">
                        {r.runId}
                        {r.simulated ? <SimBadge className="scale-90" /> : <LiveBadge className="scale-90" />}
                      </span>
                    </td>
                    <td className="px-2 py-2.5">
                      <span className="flex -space-x-1">
                        {runProviders(r).map((p) => (
                          <ProviderMark key={p} provider={p} size={20} className="ring-2 ring-surface" />
                        ))}
                      </span>
                    </td>
                    <td className="tabular px-2 py-2.5 text-muted">{relTime(r.createdAt)}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{duration(r.startedAt ? (r.endedAt ? Date.parse(r.endedAt) : Date.now()) - Date.parse(r.startedAt) : null)}</td>
                    <td className="tabular px-2 py-2.5 text-muted">{r.tests ? `${r.tests.passed}/${r.tests.total}` : '—'}</td>
                    <td className="tabular px-2 py-2.5 text-right text-muted">
                      {r.cost.observations ? money(r.cost.estimated + r.cost.billed) : '—'}
                      {r.cost.unknownCount ? <span className="ml-1 text-faint" title={`${r.cost.unknownCount} observation(s) with unknown cost — not summed`}>+?</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link href={`/runs/${r.runId}${historyMode ? '?replay=1' : ''}`} className="text-[12px] text-telemetry opacity-70 group-hover:opacity-100 hover:underline">
                        {historyMode ? 'Replay →' : 'Open →'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
