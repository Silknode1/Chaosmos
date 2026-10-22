'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GitBranch, Plus, TerminalSquare } from 'lucide-react';
import type { RunEvent } from '@chaosmos/contracts';
import { reduceEvents } from '@chaosmos/orchestration';
import { clockSeconds, duration, relTime } from '@/lib/format';
import { PROVIDER_META, statusTone, TONE_STYLES } from '@/lib/providers';
import { useLive } from '@/lib/live-store';
import { cx, SimBadge, StatusChip } from '@/components/ui/primitives';
import { useRunLedger } from '@/components/runs/RunDetailView';

const TYPE_COLOR: Record<string, string> = {
  'step.started': '#7ee0b6',
  'step.completed': '#7ee0b6',
  'step.failed': '#f16c81',
  'tool.started': '#9a978f',
  'tool.completed': '#c9c6be',
  'tool.failed': '#f16c81',
  'artifact.created': '#f3b45a',
  'cost.observed': '#66635c',
  'approval.requested': '#f3b45a',
  'test.completed': '#7ee0b6',
};

function line(e: RunEvent): string {
  const p = e.payload;
  switch (e.type) {
    case 'step.started':
      return `▶ start ${String(p.label ?? p.stepKey)}${p.worktree ? `  worktree=${String(p.worktree)}` : ''}`;
    case 'tool.started':
      return `$ ${String(p.tool)}  [${String(p.sideEffect ?? 'n/a')}]`;
    case 'tool.completed':
      return `  ✓ ${String(p.tool)}${p.result ? ` — ${String(p.result)}` : ''}`;
    case 'tool.failed':
      return `  ✗ ${String(p.tool)} — ${String(p.error ?? 'failed')}`;
    case 'artifact.created':
      return `  + artifact ${String(p.name)} (${String(p.kind)})`;
    case 'cost.observed':
      return `  · cost ${p.amount === null || p.amount === undefined ? 'unknown' : `$${Number(p.amount).toFixed(4)}`} [${String(p.provenance)}]`;
    case 'step.completed':
      return `■ done (${String(p.status ?? 'succeeded')})`;
    case 'step.failed':
      return `■ FAILED exit=${String(p.exitCode ?? '?')} ${String(p.reason ?? '')}`;
    case 'test.completed':
      return `  tests ${String(p.passed)}/${String(p.testCount)} passed · ${String(p.suite ?? '')}`;
    case 'approval.requested':
      return `⚑ approval requested: ${String(p.operation)}`;
    default:
      return e.type;
  }
}

function Console({ title, provider, events, status, worktree }: { title: string; provider?: keyof typeof PROVIDER_META; events: RunEvent[]; status: string; worktree?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [events.length]);
  const color = provider ? PROVIDER_META[provider].color : '#9a978f';
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-inset" aria-label={`${title} event console`}>
      <header className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} />
        <span className="font-[family-name:var(--font-display)] text-[13px] font-semibold tracking-wide text-ink uppercase">{title}</span>
        <span className="font-mono text-[10.5px] text-muted">{provider ? PROVIDER_META[provider].label : 'runtime'}</span>
        <span className="ml-auto">
          <StatusChip status={status} size="xs" />
        </span>
      </header>
      <div className="flex items-center gap-3 border-b border-line-soft px-3 py-1.5 font-mono text-[10.5px] text-faint">
        <GitBranch size={11} /> {worktree ?? 'no worktree'}
        <span className="ml-auto">structured events — not PTY output</span>
      </div>
      <div ref={ref} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3 font-mono text-[11.5px] leading-[1.7]">
        {events.length === 0 ? <div className="text-faint">waiting for first event…</div> : null}
        {events.map((e) => (
          <div key={e.id} className="flash-in flex gap-3">
            <span className="shrink-0 text-faint">{clockSeconds(e.occurredAt)}</span>
            <span style={{ color: TYPE_COLOR[e.type] ?? '#c9c6be' }} className="[overflow-wrap:anywhere]">
              {line(e)}
            </span>
          </div>
        ))}
        {status === 'running' ? <div className="mt-1 h-3.5 w-2 animate-pulse bg-[#f3b45a] motion-reduce:animate-none" /> : null}
      </div>
    </section>
  );
}

export function ForgeOverview() {
  const { runs, hosts, approvals } = useLive();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const list = useMemo(() => Object.values(runs).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')), [runs]);
  const fallback = list.find((r) => r.status === 'running' || r.status === 'waiting_for_approval') ?? list[0];
  const runId = params.get('run') ?? fallback?.runId;
  const select = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set('run', id);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };
  const counts = {
    active: list.filter((r) => ['queued', 'running', 'waiting_for_approval'].includes(r.status)).length,
    unknown: list.filter((r) => r.status === 'unknown').length,
    online: hosts.filter((h) => h.status === 'online').length,
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
        <div>
          <div className="font-mono text-[10.5px] tracking-[0.2em] text-primary uppercase">Forge workspace</div>
          <h1 className="font-[family-name:var(--font-display)] text-[28px] leading-none font-semibold tracking-tight text-ink">Agent consoles</h1>
        </div>
        <div className="flex flex-wrap items-center gap-4 font-mono text-[11.5px] text-muted">
          <span>
            active <b className="text-ink">{counts.active}</b>
          </span>
          <span>
            awaiting approval <b className="text-[#f3b45a]">{approvals.length}</b>
          </span>
          <span>
            unknown <b className="text-ink">{counts.unknown}</b>
          </span>
          <span>
            hosts online <b className="text-[#7ee0b6]">{counts.online}</b>
          </span>
          <Link href="/missions/new" className="btn-primary focus-ring flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] px-3 font-sans text-[12.5px] font-semibold">
            <Plus size={14} /> Mission
          </Link>
        </div>
      </div>
      <div className="grid min-h-[calc(100dvh-210px)] gap-3 lg:grid-cols-[270px_minmax(0,1fr)]">
        <nav aria-label="Run ledger" className="scrollbar-thin max-h-[calc(100dvh-210px)] overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface">
          <div className="sticky top-0 border-b border-line bg-surface px-3 py-2 font-mono text-[10.5px] tracking-[0.15em] text-faint uppercase">Run ledger · {list.length}</div>
          <ul>
            {list.map((r) => {
              const t = TONE_STYLES[statusTone(r.status)];
              return (
                <li key={r.runId}>
                  <button onClick={() => select(r.runId)} aria-current={r.runId === runId} className={cx('focus-ring flex w-full flex-col gap-0.5 border-b border-line-soft px-3 py-2 text-left', r.runId === runId ? 'bg-raised shadow-[inset_2px_0_0_#f3b45a]' : 'hover:bg-white/[0.025]')}>
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: t.dot }} />
                      <span className="truncate font-mono text-[11px] text-ink">{r.runId}</span>
                      <span className="ml-auto shrink-0 font-mono text-[10px] text-faint">{relTime(r.createdAt).replace(' ago', '')}</span>
                    </span>
                    <span className="truncate pl-3.5 text-[12px] text-muted">{r.goal}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        {runId ? <ForgeRun key={runId} runId={runId} /> : <div className="grid place-items-center text-muted">No runs yet.</div>}
      </div>
    </div>
  );
}

function ForgeRun({ runId }: { runId: string }) {
  const { detail, events } = useRunLedger(runId);
  const projection = useMemo(() => reduceEvents(runId, events, detail?.workflow ?? undefined), [runId, events, detail?.workflow]);
  const [inspector, setInspector] = useState<'diff' | 'tests' | 'gate'>('diff');
  if (!detail) return <div className="animate-pulse rounded-[var(--radius-card)] bg-white/[0.02]" />;
  const agentSteps = (detail.workflow?.steps ?? []).filter((s) => s.type === 'agent');
  const build = agentSteps.filter((s) => s.stage === 'build');
  const panes = build.length ? build : agentSteps.slice(0, 2);
  const patch = detail.artifacts.find((a) => a.kind === 'patch');
  const pending = detail.approvals.find((a) => a.status === 'pending');
  const elapsed = projection.startedAt ? (projection.endedAt ? Date.parse(projection.endedAt) : Date.now()) - Date.parse(projection.startedAt) : null;
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-2.5">
        <StatusChip status={projection.status} size="xs" />
        {detail.run.simulated ? <SimBadge /> : null}
        <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{detail.run.goal}</span>
        <span className="font-mono text-[11px] text-muted">elapsed {duration(elapsed)}</span>
        <Link href={`/runs/${runId}`} className="font-mono text-[11px] text-[#f3b45a] hover:underline">
          open run →
        </Link>
      </div>
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-h-[420px] min-w-0 flex-col gap-3 md:flex-row">
          {panes.map((s) => {
            const st = projection.steps[s.id];
            return <Console key={s.id} title={s.label} provider={st?.provider ?? s.provider} status={st?.status ?? 'pending'} worktree={st?.worktree} events={events.filter((e) => e.payload.stepKey === s.id)} />;
          })}
        </div>
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface" aria-label="Inspector">
          <div className="flex border-b border-line" role="tablist">
            {(['diff', 'tests', 'gate'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={inspector === t} onClick={() => setInspector(t)} className={cx('focus-ring flex-1 py-2 font-mono text-[11px] tracking-wider uppercase', inspector === t ? 'bg-raised text-[#f3b45a]' : 'text-muted hover:text-ink')}>
                {t}
              </button>
            ))}
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
            {inspector === 'diff' ? (
              patch?.preview ? (
                <pre className="font-mono text-[11px] leading-relaxed">
                  {patch.preview.split('\n').map((l, i) => (
                    <div key={i} className={cx(l.startsWith('+') && !l.startsWith('+++') && 'text-[#7ee0b6]', l.startsWith('-') && !l.startsWith('---') && 'text-[#f16c81]', l.startsWith('@@') && 'text-[#f3b45a]', !/^[+\-@]/.test(l) && 'text-muted')}>
                      {l || ' '}
                    </div>
                  ))}
                </pre>
              ) : (
                <p className="font-mono text-[11.5px] text-faint">no patch artifact yet</p>
              )
            ) : null}
            {inspector === 'tests' ? (
              projection.tests ? (
                <div className="font-mono text-[12px] text-ink">
                  <div className="text-[28px] font-semibold text-[#7ee0b6]">
                    {projection.tests.passed}/{projection.tests.total}
                  </div>
                  passed · {projection.tests.failed} failed
                </div>
              ) : (
                <p className="font-mono text-[11.5px] text-faint">verify step has not reported</p>
              )
            ) : null}
            {inspector === 'gate' ? (
              pending ? (
                <div className="text-[12.5px]">
                  <p className="text-ink">
                    <TerminalSquare size={13} className="mr-1 inline text-[#f3b45a]" /> {pending.operation}
                  </p>
                  <pre className="mt-2 rounded border border-line-soft bg-inset p-2 font-mono text-[11px] text-muted">{JSON.stringify(pending.detail.arguments, null, 2)}</pre>
                  <Link href={`/approvals?id=${pending.id}`} className="btn-primary focus-ring mt-3 inline-flex h-8 items-center rounded-[var(--radius-control)] px-3 text-[12px] font-semibold">
                    Review in Approval Center
                  </Link>
                </div>
              ) : (
                <p className="font-mono text-[11.5px] text-faint">no pending gate for this run</p>
              )
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
