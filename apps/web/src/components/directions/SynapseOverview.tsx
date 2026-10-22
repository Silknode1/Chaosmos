'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { Host, ProviderId } from '@chaosmos/contracts';
import { PROVIDER_IDS } from '@chaosmos/contracts';
import type { RunSummary } from '@/lib/api';
import { relTime } from '@/lib/format';
import { PROVIDER_META, statusTone, TONE_STYLES } from '@/lib/providers';
import { useLive, useLiveEvents } from '@/lib/live-store';
import { cx, SimBadge, StatusChip } from '@/components/ui/primitives';
import { runProviders } from '@/components/runs/RunsTable';

type NodeKind = 'core' | 'host' | 'provider' | 'run';
interface GNode {
  id: string;
  kind: NodeKind;
  x: number;
  y: number;
  r: number;
  color: string;
  label: string;
  sub?: string;
  ref?: RunSummary | Host | ProviderId;
}
interface GEdge {
  id: string;
  a: string;
  b: string;
  color: string;
  dashed?: boolean;
  weight: number;
}

const CX = 450;
const CY = 380;
const polar = (r: number, deg: number) => ({ x: CX + r * Math.cos((deg * Math.PI) / 180), y: CY + r * Math.sin((deg * Math.PI) / 180) });

export function SynapseOverview() {
  const { runs, hosts } = useLive();
  const [selected, setSelected] = useState<string>('core');
  const [ripples, setRipples] = useState<{ id: number; edge: string }[]>([]);

  const recent = useMemo(() => Object.values(runs).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 26), [runs]);

  const { nodes, edges } = useMemo(() => {
    const nodes: GNode[] = [{ id: 'core', kind: 'core', ...polar(0, 0), r: 26, color: '#9d8cff', label: 'Control plane', sub: 'events · policy · scheduler' }];
    const edges: GEdge[] = [];
    hosts.forEach((h, i) => {
      const p = polar(118, -90 + (i * 360) / Math.max(1, hosts.length) + 20);
      nodes.push({ id: `host:${h.id}`, kind: 'host', ...p, r: 13, color: h.simulated ? '#f3b45a' : h.status === 'online' ? '#5ee4ff' : '#8fa3c7', label: h.name, sub: h.simulated ? 'simulated host' : `${h.status} · ${h.os}`, ref: h });
      edges.push({ id: `core-${h.id}`, a: 'core', b: `host:${h.id}`, color: h.simulated ? '#f3b45a' : '#5ee4ff', dashed: h.simulated || h.status !== 'online', weight: 1.4 });
    });
    PROVIDER_IDS.forEach((p, i) => {
      const pos = polar(222, -45 + i * 90);
      nodes.push({ id: `prov:${p}`, kind: 'provider', ...pos, r: 17, color: PROVIDER_META[p].color, label: PROVIDER_META[p].label, ref: p });
      for (const h of hosts) {
        const real = h.adapters.find((a) => a.provider === p && a.installed);
        if (real && !h.simulated) edges.push({ id: `h-${h.id}-${p}`, a: `host:${h.id}`, b: `prov:${p}`, color: PROVIDER_META[p].color, weight: 1.6 });
        else if (h.simulated && h.id === 'host_mac_demo') edges.push({ id: `h-${h.id}-${p}`, a: `host:${h.id}`, b: `prov:${p}`, color: '#f3b45a', dashed: true, weight: 0.8 });
      }
    });
    recent.forEach((r, i) => {
      const pos = polar(318 + (i % 2) * 16, -90 + (i * 360) / Math.max(1, recent.length));
      const t = TONE_STYLES[statusTone(r.status)];
      nodes.push({ id: `run:${r.runId}`, kind: 'run', ...pos, r: r.status === 'running' || r.status === 'waiting_for_approval' ? 7 : 5, color: t.dot, label: r.goal, sub: r.runId, ref: r });
      for (const p of runProviders(r)) edges.push({ id: `r-${r.runId}-${p}`, a: `run:${r.runId}`, b: `prov:${p}`, color: PROVIDER_META[p].color, weight: 0.7 });
    });
    return { nodes, edges };
  }, [hosts, recent]);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const neighbors = useMemo(() => {
    const set = new Set<string>([selected]);
    for (const e of edges) {
      if (e.a === selected) set.add(e.b);
      if (e.b === selected) set.add(e.a);
    }
    return set;
  }, [edges, selected]);

  useLiveEvents((env) => {
    if (!env.event.provider) return;
    const edge = `r-${env.event.runId}-${env.event.provider}`;
    const id = Date.now() + Math.random();
    setRipples((cur) => [...cur.slice(-10), { id, edge }]);
    setTimeout(() => setRipples((cur) => cur.filter((r) => r.id !== id)), 900);
  });

  const sel = byId.get(selected);
  const linkedRuns = sel?.kind === 'provider' ? recent.filter((r) => runProviders(r).includes(sel.ref as ProviderId)) : sel?.kind === 'host' ? recent.filter((r) => r.hostId === (sel.ref as Host).id) : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] tracking-[0.3em] text-telemetry/80 uppercase">Synapse explorer</div>
          <h1 className="font-[family-name:var(--font-display)] text-[42px] leading-none text-ink italic">What touched what</h1>
          <p className="mt-2 max-w-xl text-[13px] text-muted">A relationship lens over the same ledger: control plane → hosts → provider adapters → runs. Edges ripple once when a real event crosses them. Not a second orchestrator.</p>
        </div>
        <div className="flex flex-wrap gap-3 text-[11.5px] text-muted">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#5ee4ff]" /> online host</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#f3b45a]" /> simulated</span>
          <span className="flex items-center gap-1.5"><span className="h-px w-5 border-t border-dashed border-[#f3b45a]" /> fixture link</span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="card overflow-hidden">
          <svg viewBox="0 0 900 760" className="block h-auto w-full" role="group" aria-label="Relationship graph of hosts, providers and runs">
            <defs>
              <radialGradient id="syn-core" cx="50%" cy="45%" r="60%">
                <stop offset="0" stopColor="#efeaff" />
                <stop offset="0.5" stopColor="#9d8cff" />
                <stop offset="1" stopColor="#3b2f9e" />
              </radialGradient>
              <filter id="syn-glow" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="7" />
              </filter>
            </defs>
            {[118, 222, 326].map((r) => (
              <circle key={r} cx={CX} cy={CY} r={r} fill="none" stroke="#232850" strokeDasharray={r === 326 ? '2 6' : undefined} />
            ))}
            {edges.map((e) => {
              const a = byId.get(e.a)!;
              const b = byId.get(e.b)!;
              const lit = neighbors.has(e.a) && neighbors.has(e.b) && (e.a === selected || e.b === selected);
              const mx = (a.x + b.x) / 2 + (CY - (a.y + b.y) / 2) * 0.08;
              const my = (a.y + b.y) / 2 + ((a.x + b.x) / 2 - CX) * 0.08;
              const d = `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`;
              const ripple = ripples.some((r) => r.edge === e.id);
              return (
                <g key={e.id}>
                  <path d={d} fill="none" stroke={e.color} strokeOpacity={lit ? 0.85 : 0.18} strokeWidth={lit ? e.weight + 0.8 : e.weight} strokeDasharray={e.dashed ? '3 5' : undefined} />
                  {ripple ? <path d={d} fill="none" stroke="#ffffff" strokeWidth={2.4} strokeOpacity={0.9} /> : null}
                </g>
              );
            })}
            {nodes.map((n) => {
              const isSel = n.id === selected;
              const dim = !neighbors.has(n.id) && selected !== 'core';
              return (
                <g key={n.id} role="button" tabIndex={0} aria-label={`${n.label}${n.sub ? `, ${n.sub}` : ''}`} className="cursor-pointer outline-none" opacity={dim ? 0.35 : 1} onClick={() => setSelected(n.id)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setSelected(n.id))}>
                  <title>{`${n.label}${n.sub ? ` — ${n.sub}` : ''}`}</title>
                  <circle cx={n.x} cy={n.y} r={n.r * 2} fill={n.color} opacity={isSel ? 0.45 : 0.18} filter="url(#syn-glow)" />
                  {n.kind === 'core' ? (
                    <circle cx={n.x} cy={n.y} r={n.r} fill="url(#syn-core)" />
                  ) : (
                    <circle cx={n.x} cy={n.y} r={n.r} fill="#0b0d1c" stroke={n.color} strokeWidth={isSel ? 2.6 : 1.6} />
                  )}
                  {n.kind === 'provider' ? (
                    <text x={n.x} y={n.y + 4} textAnchor="middle" className="font-mono text-[11px] font-semibold" fill={n.color}>
                      {PROVIDER_META[n.ref as ProviderId].glyph}
                    </text>
                  ) : null}
                  {n.kind === 'run' ? <circle cx={n.x} cy={n.y} r={2} fill="#fff" /> : null}
                  {n.kind !== 'run' ? (
                    <text x={n.x} y={n.y + n.r + 16} textAnchor="middle" className="text-[12px]" fill="#d4d8f0" style={{ fontFamily: n.kind === 'core' ? 'var(--font-instrument-serif)' : 'var(--font-sans)', fontSize: n.kind === 'core' ? 17 : 11.5, fontStyle: n.kind === 'core' ? 'italic' : undefined }}>
                      {n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
        <aside className="card h-fit p-5" aria-live="polite">
          {sel ? (
            <>
              <div className="text-[11px] tracking-[0.25em] text-faint uppercase">{sel.kind}</div>
              <h2 className="mt-1 font-[family-name:var(--font-display)] text-[26px] leading-tight text-ink italic">{sel.label}</h2>
              {sel.sub ? <p className="mt-1 font-mono text-[11.5px] text-muted">{sel.sub}</p> : null}
              {sel.kind === 'run' ? (
                <RunRelations run={sel.ref as RunSummary} />
              ) : sel.kind === 'host' ? (
                <div className="mt-4 space-y-2 text-[12.5px] text-muted">
                  <div className="flex items-center gap-2">
                    <StatusChip status={(sel.ref as Host).status} size="xs" />
                    {(sel.ref as Host).simulated ? <SimBadge /> : null}
                  </div>
                  <p>Adapters reported: {(sel.ref as Host).adapters.filter((a) => a.installed).map((a) => PROVIDER_META[a.provider].short).join(', ') || 'none installed'}</p>
                  <p>Last heartbeat {relTime((sel.ref as Host).lastHeartbeatAt)}</p>
                  <Link className="text-telemetry hover:underline" href="/fleet">
                    Open in Fleet →
                  </Link>
                </div>
              ) : sel.kind === 'provider' ? (
                <p className="mt-4 text-[12.5px] text-muted">{linkedRuns.length} of the last {recent.length} runs used this provider.</p>
              ) : (
                <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
                  {hosts.filter((h) => h.status === 'online').length} host(s) heartbeating, {recent.length} recent runs shown. Select any node to trace its relationships.
                </p>
              )}
              {linkedRuns.length ? (
                <ul className="mt-3 flex max-h-[300px] flex-col gap-1 overflow-y-auto">
                  {linkedRuns.map((r) => (
                    <li key={r.runId}>
                      <button onClick={() => setSelected(`run:${r.runId}`)} className="focus-ring flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-white/[0.04]">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: TONE_STYLES[statusTone(r.status)].dot }} />
                        <span className="truncate text-ink/90">{r.goal}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function RunRelations({ run }: { run: RunSummary }) {
  const steps = Object.values(run.steps);
  return (
    <div className="mt-4 flex flex-col gap-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip status={run.status} size="xs" />
        {run.simulated ? <SimBadge /> : null}
        <span className="text-muted">{relTime(run.createdAt)}</span>
      </div>
      <div>
        <div className="mb-1 text-[11px] tracking-[0.2em] text-faint uppercase">Touched</div>
        <ul className="space-y-1">
          {steps.map((s) => (
            <li key={s.stepKey} className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.provider ? PROVIDER_META[s.provider].color : '#8fa3c7' }} />
              <span className="text-ink/90">{s.label}</span>
              <span className="text-muted">{s.provider ? PROVIDER_META[s.provider].short : 'runtime'}</span>
              <span className={cx('ml-auto text-[11px]', TONE_STYLES[statusTone(s.status)].text)}>{s.status.replace(/_/g, ' ')}</span>
            </li>
          ))}
        </ul>
      </div>
      {run.artifacts.length ? (
        <div>
          <div className="mb-1 text-[11px] tracking-[0.2em] text-faint uppercase">Artifacts</div>
          <p className="font-mono text-[11.5px] text-muted">{run.artifacts.map((a) => a.name).join(' · ')}</p>
        </div>
      ) : null}
      <Link href={`/runs/${run.runId}`} className="text-telemetry hover:underline">
        Open run →
      </Link>
    </div>
  );
}
