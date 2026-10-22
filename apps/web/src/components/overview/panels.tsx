'use client';

import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { Activity, AlertTriangle, ChevronRight, CircleDollarSign, Gauge, Info, ShieldCheck } from 'lucide-react';
import type { Host, ProviderId, RunEvent, StreamEnvelope } from '@chaosmos/contracts';
import { PROVIDER_IDS } from '@chaosmos/contracts';
import { costSeries, formatShare, providerActivity, type Kpis, type RoutingLink, type RoutingNode, type RoutingProjection } from '@chaosmos/telemetry';
import type { RunSummary } from '@/lib/api';
import { duration, humanize, money, pct, relTime } from '@/lib/format';
import { PROVIDER_META } from '@/lib/providers';
import { useLive } from '@/lib/live-store';
import { OperationIcon, operationLabel } from '@/components/approvals/ApprovalPanel';
import { Card, CardHeader, cx, EmptyState, IconTile, LiveBadge, ProviderMark, Segmented, SimBadge, Sparkline, StatusChip } from '@/components/ui/primitives';
import { useAlerts } from './alerts';

// ── KPI row ──────────────────────────────────────────────────────────────────

function Kpi({ href, icon, color, label, value, foot, badge, delay = 0 }: { href: string; icon: ReactNode; color: string; label: string; value: ReactNode; foot: ReactNode; badge?: ReactNode; delay?: number }) {
  return (
    <Link href={href} className="card card-interactive rise focus-ring group flex items-center gap-4 px-3.5 py-3.5 sm:px-5 sm:py-4" style={{ animationDelay: `${delay}ms` }}>
      <span className="hidden sm:inline-grid">
        <IconTile color={color}>{icon}</IconTile>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted">
          {label}
          {badge}
        </div>
        <div className="tabular mt-0.5 text-[26px] leading-tight font-semibold tracking-[-0.02em] text-ink">{value}</div>
        <div className="mt-1 text-[11.5px] leading-snug text-muted sm:truncate">{foot}</div>
      </div>
      <ChevronRight size={16} className="text-faint opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
}

export function KpiRow({ kpis, replay }: { kpis: Kpis; replay?: boolean }) {
  const { approvals } = useLive();
  const oldest = approvals.reduce<string | undefined>((m, a) => (!m || a.requestedAt < m ? a.requestedAt : m), undefined);
  const sim = kpis.simulatedRuns > 0 && kpis.simulatedRuns === kpis.totalRuns;
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      <Kpi
        href="/runs?status=queued,running,waiting_for_approval,unknown"
        icon={<Activity size={19} />}
        color="#805cf5"
        label="Active runs"
        value={kpis.active.count}
        badge={replay ? <SimBadge>Replay</SimBadge> : null}
        foot={
          <>
            {kpis.active.unknown ? <span className="text-[#c9d2e3]">{kpis.active.unknown} unknown · </span> : null}
            {kpis.totalRuns} runs in {kpis.windowLabel}
          </>
        }
      />
      <Kpi
        href="/runs?status=succeeded,failed,cancelled"
        icon={<Gauge size={19} />}
        color="#2ccfaf"
        label="Success rate"
        delay={60}
        value={pct(kpis.outcomes.successRate)}
        foot={
          kpis.outcomes.successRate === null ? (
            'No finished runs yet'
          ) : (
            <>
              {kpis.outcomes.succeeded} of {kpis.outcomes.succeeded + kpis.outcomes.failed} · {kpis.outcomes.cancelled} cancelled excl.
            </>
          )
        }
      />
      <Kpi
        href="/approvals"
        icon={<ShieldCheck size={19} />}
        color="#f3b45a"
        label="Approval queue"
        delay={120}
        value={approvals.length}
        foot={oldest ? <>oldest waiting {relTime(oldest).replace(' ago', '')}</> : 'Nothing waiting on you'}
      />
      <Kpi
        href="/analytics#cost"
        icon={<CircleDollarSign size={19} />}
        color="#26bce3"
        label="Est. spend"
        delay={180}
        badge={sim ? <SimBadge>Sim</SimBadge> : null}
        value={kpis.spend.observations ? money(kpis.spend.estimated + kpis.spend.billed) : '—'}
        foot={
          kpis.spend.observations ? (
            <>
              billed {kpis.spend.billed ? money(kpis.spend.billed) : 'none'} · {kpis.spend.unknownCount} unknown
            </>
          ) : (
            'No cost observations'
          )
        }
      />
    </div>
  );
}

// ── Approval queue ───────────────────────────────────────────────────────────

export function ApprovalQueueCard({ onOpen, className }: { onOpen: (id: string) => void; className?: string }) {
  const { approvals, runs } = useLive();
  return (
    <Card className={cx('flex flex-col', className)} aria-labelledby="aq-title">
      <CardHeader
        id="aq-title"
        title={
          <>
            Approval queue <span className="tabular rounded-full bg-white/[0.06] px-1.5 text-[11.5px] text-muted">{approvals.length}</span>
          </>
        }
        right={
          <Link href="/approvals" className="focus-ring flex items-center gap-1 text-[12px] text-muted hover:text-ink">
            View all <ChevronRight size={14} />
          </Link>
        }
      />
      <ul className="flex flex-col gap-2 px-3 pb-3">
        {approvals.length === 0 ? (
          <li>
            <EmptyState icon={<ShieldCheck size={22} />} title="Nothing needs approval" body="External writes (pull requests, merges, deploys) stop here and wait for you. Approvals are never self-granted by agents." />
          </li>
        ) : null}
        {approvals.slice(0, 4).map((a) => {
          const run = runs[a.runId];
          const left = Date.parse(a.expiresAt) - Date.now();
          return (
            <li key={a.id}>
              <button onClick={() => onOpen(a.id)} className="focus-ring flex w-full items-center gap-3 rounded-[10px] border border-line-soft bg-raised/40 px-3 py-2.5 text-left transition-colors hover:border-warning/35 hover:bg-raised/70">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-warning/30 bg-warning/10 text-warning">
                  <OperationIcon op={a.operation} size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{operationLabel(a.operation)}</span>
                  <span className="block truncate text-[11.5px] text-muted">{run?.goal ?? a.runId}</span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <StatusChip status="pending" size="xs" />
                  <span className={cx('tabular text-[10.5px]', left < 10 * 60_000 ? 'text-warning' : 'text-faint')}>{relTime(a.requestedAt)}</span>
                </span>
              </button>
            </li>
          );
        })}
        {approvals.length > 4 ? (
          <li className="px-1 text-[11.5px] text-muted">
            +{approvals.length - 4} more · <Link href="/approvals" className="text-telemetry hover:underline">open Approval Center</Link>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}

// ── Cost pulse ───────────────────────────────────────────────────────────────

export function CostPulseCard({ events, days, className }: { events: RunEvent[]; days: number; className?: string }) {
  const series = useMemo(() => costSeries(events, days), [events, days]);
  const [hover, setHover] = useState<number | null>(null);
  const total = series.reduce((n, p) => n + p.estimated + p.billed, 0);
  const unknown = series.reduce((n, p) => n + p.unknownCount, 0);
  const billed = series.reduce((n, p) => n + p.billed, 0);
  const allSim = events.length > 0 && events.every((e) => e.simulated);
  const max = Math.max(0.01, ...series.map((p) => p.estimated + p.billed));
  const W = 340;
  const H = 150;
  const pad = { l: 34, r: 8, t: 12, b: 22 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (series.length <= 1 ? iw / 2 : (i / (series.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.estimated + p.billed).toFixed(1)}`).join(' ');
  const hp = hover !== null ? series[hover] : undefined;
  return (
    <Card className={cx('flex flex-col', className)} aria-labelledby="cp-title" id="cost">
      <CardHeader
        id="cp-title"
        title="Cost pulse"
        right={<span className="rounded-md border border-line-soft px-2 py-0.5 text-[11.5px] text-muted">Last {days} days</span>}
      />
      <div className="px-5">
        <div className="flex items-baseline gap-2">
          <span className="tabular text-[28px] font-semibold tracking-[-0.02em] text-ink">{events.length ? money(total) : '—'}</span>
          {allSim ? <SimBadge /> : null}
        </div>
        <p className="mt-0.5 text-[11.5px] text-muted">
          Estimated spend · billed <span className="text-ink">{billed ? money(billed) : 'none observed'}</span> · <span className="text-ink">{unknown}</span> unknown (not summed)
        </p>
      </div>
      {events.length === 0 ? (
        <EmptyState title="No cost observations" body="Spend appears only when an adapter reports billed or estimated usage. Missing data stays “unknown”, never $0." />
      ) : (
        <div className="relative px-2 pt-2 pb-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Daily estimated spend over ${days} days, total ${money(total)}`} onMouseLeave={() => setHover(null)}>
            <defs>
              <linearGradient id="cp-area" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#805cf5" stopOpacity="0.55" />
                <stop offset="1" stopColor="#805cf5" stopOpacity="0" />
              </linearGradient>
              <linearGradient id="cp-bar" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="#6d8bff" stopOpacity="0.9" />
                <stop offset="1" stopColor="#4a2fd0" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={y(max * t)} y2={y(max * t)} stroke="#293652" strokeOpacity={0.6} strokeDasharray="2 4" />
                <text x={pad.l - 6} y={y(max * t) + 3.5} textAnchor="end" className="tabular fill-[#5d6d89] text-[9.5px]">
                  ${(max * t).toFixed(max < 2 ? 2 : 0)}
                </text>
              </g>
            ))}
            {series.map((p, i) => {
              const bw = Math.max(4, (iw / series.length) * 0.42);
              const v = p.estimated + p.billed;
              return <rect key={p.day} x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))} rx={2} fill="url(#cp-bar)" opacity={hover === null || hover === i ? 0.9 : 0.35} />;
            })}
            <path d={`${line} L${x(series.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z`} fill="url(#cp-area)" />
            <path d={line} fill="none" stroke="#b9a6ff" strokeWidth={2} strokeLinejoin="round" />
            {series.map((p, i) =>
              p.unknownCount ? <circle key={`u-${p.day}`} cx={x(i)} cy={pad.t + ih + 1} r={2.2} fill="none" stroke="#8fa3c7" strokeWidth={1} /> : null,
            )}
            {series.map((p, i) =>
              i % Math.ceil(series.length / 5) === 0 || i === series.length - 1 ? (
                <text key={`d-${p.day}`} x={x(i)} y={H - 5} textAnchor={i === series.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} className="fill-[#5d6d89] text-[9.5px]">
                  {new Date(`${p.day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                </text>
              ) : null,
            )}
            {series.map((p, i) => (
              <rect key={`h-${p.day}`} x={x(i) - iw / series.length / 2} y={pad.t} width={iw / series.length} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
            ))}
            {hp && hover !== null ? (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="#b9a6ff" strokeOpacity={0.4} />
                <circle cx={x(hover)} cy={y(hp.estimated + hp.billed)} r={4} fill="#fff" stroke="#805cf5" strokeWidth={2} />
              </g>
            ) : null}
          </svg>
          {hp ? (
            <div className="pointer-events-none absolute top-1 right-4 rounded-lg border border-line bg-raised/95 px-2.5 py-1.5 text-[11px] shadow-xl">
              <div className="text-muted">{new Date(`${hp.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</div>
              <div className="tabular font-semibold text-ink">{money(hp.estimated + hp.billed)} est.</div>
              <div className="text-muted">{hp.unknownCount} unknown obs.</div>
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}

// ── Agent health ─────────────────────────────────────────────────────────────

export function readinessFor(hosts: Host[], provider: ProviderId) {
  const real = hosts.filter((h) => !h.simulated && (h.status === 'online' || h.status === 'stale'));
  const found = real.flatMap((h) => h.adapters.filter((a) => a.provider === provider).map((a) => ({ host: h, a })));
  const installed = found.find((f) => f.a.installed);
  if (installed) return { state: 'installed' as const, label: `v${installed.a.version ?? '?'} · ${installed.host.name}`, auth: installed.a.authenticated };
  if (found.length) return { state: 'missing' as const, label: `Not installed on ${found.map((f) => f.host.name).join(', ')}`, auth: 'unknown' as const };
  return { state: 'unprobed' as const, label: real.length ? 'Not reported by online hosts' : 'No live host enrolled', auth: 'unknown' as const };
}

export function AgentHealthCard({ runs, className }: { runs: RunSummary[]; className?: string }) {
  const { hosts } = useLive();
  const activity = useMemo(() => providerActivity(runs), [runs]);
  return (
    <Card className={cx('flex flex-col', className)} aria-labelledby="ah-title">
      <CardHeader
        id="ah-title"
        title="Agent health"
        right={
          <Link href="/fleet" className="focus-ring flex items-center gap-1 text-[12px] text-muted hover:text-ink">
            View all <ChevronRight size={14} />
          </Link>
        }
      />
      <ul className="flex flex-col px-3 pb-3">
        {PROVIDER_IDS.map((p) => {
          const r = readinessFor(hosts, p);
          const act = activity.find((a) => a.provider === p)!;
          const tone = r.state === 'installed' ? 'success' : r.state === 'missing' ? 'danger' : 'unknown';
          const label = r.state === 'installed' ? 'Installed' : r.state === 'missing' ? 'Missing' : 'Not probed';
          return (
            <li key={p} className="flex items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-white/[0.03]">
              <ProviderMark provider={p} size={30} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium text-ink">{PROVIDER_META[p].label}</div>
                <div className="truncate text-[11px] text-muted" title={`Readiness from host probe: ${r.label}. Auth: ${r.auth}.`}>
                  {r.label}
                  {r.state === 'installed' ? ` · auth ${r.auth}` : ''}
                </div>
              </div>
              <StatusChip tone={tone} label={label} size="xs" className="hidden sm:inline-flex" />
              <span className="hidden flex-col items-end sm:flex" title="Step completions over 7 days (simulated runs)">
                <Sparkline values={act.spark} color={PROVIDER_META[p].color} width={70} height={22} label={`${PROVIDER_META[p].label} simulated step activity`} />
                <span className="tabular text-[10px] text-faint">{act.steps} sim steps</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-auto border-t border-line-soft px-5 py-2.5 text-[10.5px] leading-relaxed text-faint">Readiness = real host probes (heartbeat). Sparklines = simulated run activity.</p>
    </Card>
  );
}

// ── Alerts / activity ────────────────────────────────────────────────────────

function eventSummary(env: StreamEnvelope): string {
  const e = env.event;
  const step = typeof e.payload.stepKey === 'string' ? e.payload.stepKey : typeof e.payload.label === 'string' ? e.payload.label : '';
  const tool = typeof e.payload.tool === 'string' ? ` · ${e.payload.tool}` : '';
  return `${humanize(e.type)}${step ? ` · ${humanize(step)}` : ''}${tool}`;
}

export function AlertsActivityCard({ className }: { className?: string }) {
  const alerts = useAlerts();
  const { recent } = useLive();
  const [tab, setTab] = useState<'alerts' | 'activity'>('alerts');
  return (
    <Card className={cx('flex flex-col', className)} aria-labelledby="al-title">
      <CardHeader
        id="al-title"
        title={tab === 'alerts' ? 'System alerts' : 'Recent activity'}
        right={
          <Segmented
            label="Alerts or activity"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'alerts', label: `Alerts${alerts.length ? ` ${alerts.length}` : ''}` },
              { value: 'activity', label: 'Activity' },
            ]}
          />
        }
      />
      {tab === 'alerts' ? (
        <ul className="scrollbar-thin flex max-h-[268px] flex-col gap-2 overflow-y-auto px-3 pb-3">
          {alerts.length === 0 ? (
            <li>
              <EmptyState icon={<ShieldCheck size={22} />} title="All clear" body="No disconnected hosts, unknown runs, failures in the last 24h, or waiting approvals." />
            </li>
          ) : null}
          {alerts.slice(0, 12).map((a) => (
            <li key={a.id}>
              <Link href={a.href} className="focus-ring flex items-center gap-3 rounded-[10px] border border-line-soft bg-raised/35 px-3 py-2.5 hover:bg-raised/70">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full" style={{ color: a.color, background: `color-mix(in oklab, ${a.color} 14%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${a.color} 40%, transparent)` }}>
                  {a.severity === 'info' ? <Info size={15} /> : <AlertTriangle size={15} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-ink">{a.title}</span>
                  <span className="block truncate text-[11px] text-muted">{a.detail}</span>
                </span>
                <span className="rounded-md border border-line px-2 py-1 text-[11px] text-muted">Review</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ol className="scrollbar-thin flex max-h-[268px] flex-col overflow-y-auto px-3 pb-3" aria-live="polite" aria-relevant="additions">
          {recent.length === 0 ? (
            <li>
              <EmptyState icon={<Activity size={22} />} title="No events yet" body="Start a simulated mission to watch the event stream." />
            </li>
          ) : null}
          {recent.slice(0, 40).map((env) => (
            <li key={env.cursor} className="flash-in">
              <Link href={`/runs/${env.event.runId}`} className="focus-ring flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.03]">
                <span className="tabular w-10 shrink-0 font-mono text-[10.5px] text-faint">#{env.event.sequence}</span>
                <ProviderMark provider={env.event.provider ?? 'core'} size={18} />
                <span className="min-w-0 flex-1 truncate text-ink/90">{eventSummary(env)}</span>
                {env.event.simulated ? <span className="font-mono text-[9px] tracking-wider text-[#f6c98a]/70">SIM</span> : <span className="font-mono text-[9px] tracking-wider text-success">LIVE</span>}
                <span className="tabular w-14 shrink-0 text-right text-[10.5px] text-faint">{relTime(env.event.occurredAt).replace(' ago', '')}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

// ── Mobile vertical mini-DAG ─────────────────────────────────────────────────

export function VerticalDag({ projection, onSelect }: { projection: RoutingProjection; onSelect: (n: RoutingNode) => void }) {
  const stages = ['intake', 'plan', 'build', 'verify', 'approval', 'deliver'] as const;
  return (
    <ol aria-label="Workflow stages" className="relative flex flex-col gap-2 px-4 pb-4">
      <span aria-hidden className="absolute top-3 bottom-6 left-[27px] w-px bg-gradient-to-b from-lavender/60 via-primary/40 to-telemetry/50" />
      {stages.map((s) => {
        const nodes = projection.nodes.filter((n) => n.stage === s);
        return (
          <li key={s} className="relative flex items-start gap-3">
            <span className="relative z-10 mt-1.5 h-[22px] w-[22px] shrink-0 rounded-full border border-primary/60 bg-bg shadow-[0_0_12px_rgb(128_92_245/0.5)]" />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium tracking-[0.08em] text-faint uppercase">{s}</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {nodes.filter((n) => n.count > 0 || n.kind === 'step').map((n) => (
                  <button key={n.id} onClick={() => onSelect(n)} className="focus-ring flex min-h-[36px] items-center gap-2 rounded-lg border border-line-soft bg-raised/50 px-2.5 text-[12px]">
                    <span className="h-2 w-2 rounded-full" style={{ background: PROVIDER_META[n.lane as keyof typeof PROVIDER_META]?.color ?? '#8fa3c7' }} />
                    <span className="text-ink">
                      {n.kind === 'deliver' ? '✓ ' : ''}
                      {PROVIDER_META[n.lane as keyof typeof PROVIDER_META]?.short ?? n.label}
                    </span>
                    <span className="tabular text-muted">{n.count}</span>
                    {n.active ? <span className="tabular text-telemetry">● {n.active}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          </li>
        );
      })}
      {(() => {
        const exc = projection.nodes.find((n) => n.kind === 'exception');
        return exc ? (
          <li className="relative flex items-start gap-3">
            <span className="relative z-10 mt-1.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border border-warning/70 bg-bg text-[11px] font-bold text-warning">!</span>
            <button onClick={() => onSelect(exc)} className="focus-ring mt-1 flex min-h-[36px] items-center gap-2 rounded-lg border border-warning/30 bg-warning/[0.06] px-2.5 text-[12px]">
              <span className="text-ink">Blocked / failed</span>
              <span className="tabular text-muted">{exc.count}</span>
            </button>
          </li>
        ) : null;
      })()}
    </ol>
  );
}

// ── Map drill-down inspector ─────────────────────────────────────────────────

export function MapInspector({ target, projection, runs }: { target: { node?: RoutingNode; link?: RoutingLink }; projection: RoutingProjection; runs: Record<string, RunSummary> }) {
  const ids = target.node?.runIds ?? target.link?.runIds ?? [];
  const list = ids.map((id) => runs[id]).filter((r): r is RunSummary => !!r).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const node = target.node;
  const link = target.link;
  const nodeName = (id: string) => {
    const n = projection.nodes.find((x) => x.id === id);
    if (!n) return id;
    return n.kind === 'exception' ? 'Blocked / failed' : n.kind === 'deliver' ? 'Delivered' : `${n.label} · ${PROVIDER_META[n.lane as keyof typeof PROVIDER_META]?.short ?? n.lane}`;
  };
  return (
    <div className="flex flex-col gap-4 p-5">
      {node ? (
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Reached', node.count],
            ['Active now', node.active],
            ['Failed / unknown', node.failed],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-xl border border-line-soft bg-inset/60 px-3 py-2.5">
              <div className="text-[10.5px] text-muted">{k}</div>
              <div className="tabular text-[20px] font-semibold text-ink">{v}</div>
            </div>
          ))}
        </div>
      ) : null}
      {link ? (
        <div className="rounded-xl border border-line-soft bg-inset/60 p-4 text-[12.5px]">
          <div className="text-muted">Transition</div>
          <div className="mt-0.5 text-ink">
            {nodeName(link.source)} → {nodeName(link.target)}
          </div>
          <div className="tabular mt-3 text-[22px] font-semibold text-ink">
            {link.count} <span className="text-[13px] font-normal text-muted">of {link.denominator} runs that reached the source</span>
          </div>
          <div className="mt-1 text-muted">Share {formatShare(link.count, link.denominator)} · {link.active} active now</div>
        </div>
      ) : null}
      <p className="text-[11.5px] leading-relaxed text-faint">Widths count runs in the selected window that took this path. Derived from the persisted event ledger — every number below links to its run.</p>
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-medium tracking-[0.08em] text-faint uppercase">Runs ({list.length})</div>
        {list.length ? (
          <Link className="text-[12px] text-telemetry hover:underline" href={`/runs?ids=${list.map((r) => r.runId).join(',')}&from=${encodeURIComponent(node ? nodeName(node.id) : link ? `${nodeName(link.source)} → ${nodeName(link.target)}` : '')}`}>
            Open in Runs →
          </Link>
        ) : null}
      </div>
      <ul className="flex flex-col gap-1.5">
        {list.map((r) => (
          <li key={r.runId}>
            <Link href={`/runs/${r.runId}`} className="focus-ring flex items-center gap-3 rounded-lg border border-line-soft bg-raised/35 px-3 py-2 hover:bg-raised/70">
              <StatusChip status={r.status} size="xs" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] text-ink">{r.goal}</span>
                <span className="block font-mono text-[10.5px] text-faint">
                  {r.runId} · {relTime(r.createdAt)} · {duration(r.startedAt && r.endedAt ? Date.parse(r.endedAt) - Date.parse(r.startedAt) : null)}
                </span>
              </span>
              {r.simulated ? <SimBadge /> : <LiveBadge />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
