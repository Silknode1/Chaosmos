'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunEvent } from '@chaosmos/contracts';
import { formatShare, type RoutingLink, type RoutingNode, type RoutingProjection } from '@chaosmos/telemetry';
import { PROVIDER_META } from '@/lib/providers';

/**
 * Operations routing map. Geometry is deterministic (stable node positions);
 * ribbon width = runs that traversed the transition in scope; pulses fire once
 * per real event and settle — idle ribbons stay static.
 */

const W = 1000;
const STAGE_X: Record<string, number> = { intake: 58, plan: 210, build: 378, verify: 540, approval: 696, deliver: 842 };
const SINK_X = 950;
const EXC_X = 770;
const LANE_GAP = 70;
const TOP = 78;
const STAGE_LABEL: Record<string, string> = { intake: 'Intake', plan: 'Plan', build: 'Build', verify: 'Verify', approval: 'Approval', deliver: 'Propose PR', sink: 'Deliver' };
const EXC_COLOR = '#f16c81';

type Pt = { x: number; y: number };

interface Pulse {
  id: number;
  d?: string;
  at?: Pt;
  color: string;
  kind: 'travel' | 'ping';
}

export interface RoutingMapProps {
  projection: RoutingProjection;
  subscribe: (listener: (e: RunEvent) => void) => () => void;
  onSelectNode: (n: RoutingNode) => void;
  onSelectLink: (l: RoutingLink) => void;
  selectedId?: string;
  dimmed?: boolean;
}

function laneColor(lane: string): string {
  if (lane === 'exception') return EXC_COLOR;
  return PROVIDER_META[lane as keyof typeof PROVIDER_META]?.color ?? '#8fa3c7';
}

function displayLanes(lanes: string[]): string[] {
  // Planner lane in the middle so work fans out up and down (lens shape).
  const rest = lanes.filter((l) => l !== 'claude');
  if (!lanes.includes('claude')) return lanes;
  const mid = Math.floor(rest.length / 2);
  return [...rest.slice(0, Math.max(1, mid)), 'claude', ...rest.slice(Math.max(1, mid))];
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

function curve(a: Pt, b: Pt, offA = 11, offB = 11): string {
  const x1 = a.x + offA;
  const x2 = b.x - offB;
  const dx = Math.max(30, (x2 - x1) * 0.5);
  return `M${x1},${a.y} C${x1 + dx},${a.y} ${x2 - dx},${b.y} ${x2},${b.y}`;
}

function TravelPulse({ d, color, onDone }: { d: string; color: string; onDone: () => void }) {
  const pathRef = useRef<SVGPathElement>(null);
  const [pt, setPt] = useState<Pt | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const path = pathRef.current;
    if (!path) return;
    const len = path.getTotalLength();
    const start = performance.now();
    const dur = 760;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      const p = path.getPointAtLength(e * len);
      setPt({ x: p.x, y: p.y });
      if (k < 1) raf = requestAnimationFrame(step);
      else setTimeout(() => doneRef.current(), 160);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <g pointerEvents="none">
      <path ref={pathRef} d={d} fill="none" stroke="none" />
      {pt ? (
        <>
          <circle cx={pt.x} cy={pt.y} r={11} fill={color} opacity={0.35} filter="url(#rm-blur-lg)" />
          <circle cx={pt.x} cy={pt.y} r={3.6} fill="#fff" />
        </>
      ) : null}
    </g>
  );
}

function RoutingMapImpl({ projection, subscribe, onSelectNode, onSelectLink, selectedId, dimmed }: RoutingMapProps) {
  const reduced = useReducedMotion();
  const lanes = useMemo(() => displayLanes(projection.lanes.length ? projection.lanes : ['codex', 'claude', 'gemini']), [projection.lanes]);
  const laneY = useCallback((lane: string) => TOP + Math.max(0, lanes.indexOf(lane)) * LANE_GAP, [lanes]);
  const topY = TOP;
  const bottomY = TOP + (lanes.length - 1) * LANE_GAP;
  const centerY = (topY + bottomY) / 2;
  const excY = bottomY + 66;
  const H = excY + 46;

  const pos = useCallback(
    (n: RoutingNode | undefined): Pt => {
      if (!n) return { x: 0, y: 0 };
      if (n.kind === 'exception') return { x: EXC_X, y: excY };
      if (n.kind === 'deliver') return { x: SINK_X, y: centerY };
      return { x: STAGE_X[n.stage] ?? 0, y: laneY(n.lane) };
    },
    [centerY, excY, laneY],
  );

  const nodeById = useMemo(() => new Map(projection.nodes.map((n) => [n.id, n])), [projection.nodes]);
  const maxCount = Math.max(1, ...projection.links.map((l) => l.count));

  const geo = useMemo(
    () =>
      projection.links
        .filter((l) => l.count > 0 || l.target !== 'exception')
        .map((l) => {
          const s = nodeById.get(l.source);
          const t = nodeById.get(l.target);
          const a = pos(s);
          const b = pos(t);
          const toDeliver = t?.kind === 'deliver';
          const toExc = t?.kind === 'exception';
          const d = toExc
            ? `M${a.x + 7},${a.y + 6} C${a.x + 30},${a.y + 50} ${b.x - (b.x > a.x ? 50 : -50)},${b.y - 4} ${b.x + (b.x > a.x ? -14 : 14)},${b.y}`
            : curve(a, b, s?.kind === 'intake' ? 10 : 11, toDeliver ? 24 : 11);
          const w = l.count > 0 ? 2.6 + 14 * Math.sqrt(l.count / maxCount) : 1.2;
          return { l, a, b, d, w, from: laneColor(s?.lane ?? 'core'), to: toExc ? EXC_COLOR : laneColor(t?.kind === 'deliver' ? (s?.lane ?? 'core') : (t?.lane ?? 'core')) };
        }),
    [projection.links, nodeById, pos, maxCount],
  );
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const projRef = useRef(projection);
  projRef.current = projection;

  // ── Event → pulse ────────────────────────────────────────────────────────
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const nextId = useRef(1);
  const pushPulse = useCallback((p: Omit<Pulse, 'id'>) => {
    setPulses((cur) => (cur.length > 18 ? cur : [...cur, { ...p, id: nextId.current++ }]));
  }, []);
  const removePulse = useCallback((id: number) => setPulses((cur) => cur.filter((p) => p.id !== id)), []);

  useEffect(
    () =>
      subscribe((e) => {
        // Resolve after the projection for this batch has rendered.
        window.setTimeout(() => {
          const g = geoRef.current;
          const proj = projRef.current;
          const stepKey = typeof e.payload.stepKey === 'string' ? e.payload.stepKey : undefined;
          const into = (pred: (x: (typeof g)[number]) => boolean) => g.filter((x) => x.l.runIds.includes(e.runId) && pred(x));
          let targets: typeof g = [];
          let pingNodes: RoutingNode[] = [];
          switch (e.type) {
            case 'step.started':
            case 'approval.requested':
              targets = into((x) => nodeById.get(x.l.target)?.stepKey === stepKey);
              break;
            case 'step.completed':
            case 'approval.granted':
              pingNodes = proj.nodes.filter((n) => n.stepKey === stepKey && n.runIds.includes(e.runId));
              break;
            case 'step.failed':
            case 'approval.denied':
            case 'run.failed':
              targets = into((x) => x.l.target === 'exception');
              if (!targets.length) pingNodes = proj.nodes.filter((n) => n.kind === 'exception');
              break;
            case 'run.succeeded':
              targets = into((x) => nodeById.get(x.l.target)?.kind === 'deliver');
              break;
            default:
              return;
          }
          if (reduced) {
            for (const t of targets) pushPulse({ kind: 'ping', at: t.b, color: t.to });
          } else {
            for (const t of targets) pushPulse({ kind: 'travel', d: t.d, color: t.to });
          }
          for (const n of pingNodes) pushPulse({ kind: 'ping', at: pos(n), color: n.kind === 'exception' ? EXC_COLOR : laneColor(n.lane) });
        }, 40);
      }),
    [subscribe, reduced, pushPulse, nodeById, pos],
  );

  // Static inflow particles left of Intake: one dot per run in scope (capped).
  const particles = useMemo(() => {
    const n = Math.min(64, projection.totalRuns * 2);
    const out: { x: number; y: number; o: number; r: number }[] = [];
    for (let i = 0; i < n; i++) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      const x = 8 + col * 6.2;
      const y = centerY - 34 + row * 9 + ((col * 7) % 5);
      out.push({ x, y, o: 0.15 + (col / 8) * 0.7, r: 1 + (col / 8) * 1.2 });
    }
    return out;
  }, [projection.totalRuns, centerY]);

  const stages = ['intake', 'plan', 'build', 'verify', 'approval', 'deliver'];
  const labels = useMemo(() => {
    const placed: { x: number; y: number }[] = [];
    const out: { l: RoutingLink; x: number; y: number; label: string; toExc: boolean }[] = [];
    const candidates = [...geo].filter(({ l }) => l.count > 0 && l.target !== 'exception' && (l.count / maxCount >= 0.1 || l.id === selectedId)).sort((p, q) => q.l.count - p.l.count);
    for (const { l, a, b } of candidates) {
      const toDeliver = nodeById.get(l.target)?.kind === 'deliver';
      const x = toDeliver ? a.x + 34 : (a.x + b.x) / 2;
      const y = toDeliver ? a.y - 9 : (a.y + b.y) / 2 - (a.y === b.y ? 11 : 4);
      if (placed.some((p) => Math.abs(p.x - x) < 34 && Math.abs(p.y - y) < 14)) continue;
      placed.push({ x, y });
      out.push({ l, x, y, label: formatShare(l.count, l.denominator), toExc: false });
    }
    return out;
  }, [geo, maxCount, nodeById, selectedId]);
  const deliverNodes = projection.nodes.filter((n) => n.kind === 'deliver');
  const delivered = new Set(deliverNodes.flatMap((n) => n.runIds)).size;
  const deliverActive = projection.nodes.filter((n) => n.stepKey === 'propose_pr').reduce((a, n) => a + n.active, 0);
  const exception = projection.nodes.find((n) => n.kind === 'exception');

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-auto w-full select-none"
      role="group"
      aria-label={`Workflow routing map: ${projection.totalRuns} runs in scope across lanes ${lanes.map((l) => PROVIDER_META[l as keyof typeof PROVIDER_META]?.short ?? l).join(', ')}`}
      style={{ opacity: dimmed ? 0.55 : 1, transition: 'opacity 200ms' }}
    >
      <defs>
        <filter id="rm-blur" x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <filter id="rm-blur-lg" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <linearGradient id="rm-pill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#c7b4ff" />
          <stop offset="0.5" stopColor="#7d6cff" />
          <stop offset="1" stopColor="#2fc6ea" />
        </linearGradient>
        <linearGradient id="rm-pill-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2a1f66" stopOpacity="0.9" />
          <stop offset="1" stopColor="#0d2a44" stopOpacity="0.9" />
        </linearGradient>
        <radialGradient id="rm-deliver" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#3a2a8a" />
          <stop offset="1" stopColor="#120d33" />
        </radialGradient>
        {geo.map(({ l, a, b, from, to }) => (
          <linearGradient key={l.id} id={`rm-g-${l.id}`} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
            <stop offset="0" stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        ))}
      </defs>

      {/* Stage labels */}
      {[...stages, 'sink'].map((s) => (
        <text key={s} x={s === 'sink' ? SINK_X : STAGE_X[s]} y={30} textAnchor="middle" className="fill-[#c3cce0] text-[13px] font-medium" style={{ fontFamily: 'var(--font-sans)' }}>
          {STAGE_LABEL[s]}
        </text>
      ))}

      {/* Inflow particles */}
      {particles.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#b9a6ff" opacity={p.o * 0.6} />
      ))}

      {/* Ribbons */}
      {geo.map(({ l, d, w }) => {
        const active = l.active > 0;
        const empty = l.count === 0;
        const sel = selectedId === l.id;
        const share = formatShare(l.count, l.denominator);
        return (
          <g
            key={l.id}
            className="group cursor-pointer outline-none"
            role="button"
            tabIndex={empty ? -1 : 0}
            aria-label={`${l.source} to ${l.target}: ${l.count} of ${l.denominator} runs${active ? `, ${l.active} active` : ''}`}
            onClick={() => !empty && onSelectLink(l)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !empty && (e.preventDefault(), onSelectLink(l))}
          >
            <title>{empty ? 'No runs took this path in scope' : `${l.count} of ${l.denominator} runs (${share})${active ? ` · ${l.active} active now` : ''}`}</title>
            {empty ? (
              <path d={d} fill="none" stroke="#8fa3c7" strokeOpacity={0.22} strokeWidth={1.2} strokeDasharray="3 5" />
            ) : (
              <>
                <path d={d} fill="none" stroke={`url(#rm-g-${l.id})`} strokeWidth={w * 2.8} strokeOpacity={active || sel ? 0.55 : 0.34} filter="url(#rm-blur)" strokeLinecap="round" />
                <path d={d} fill="none" stroke={`url(#rm-g-${l.id})`} strokeWidth={w} strokeOpacity={active || sel ? 0.95 : 0.74} strokeLinecap="round" className="transition-[stroke-opacity] duration-200 group-hover:[stroke-opacity:0.95] group-focus-visible:[stroke-opacity:1]" />
                {[-0.32, 0.05, 0.36].map((k, i) => (
                  <path key={i} d={d} fill="none" stroke="#ffffff" strokeOpacity={0.16 + i * 0.05} strokeWidth={0.8} transform={`translate(0 ${k * w})`} strokeLinecap="round" />
                ))}
                <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(16, w + 8)} />
              </>
            )}
            {sel ? <path d={d} fill="none" stroke="#ffffff" strokeOpacity={0.65} strokeWidth={1.4} strokeDasharray="2 4" /> : null}
          </g>
        );
      })}

      {/* Link labels — largest flows first; a label is skipped if it would collide. */}
      {labels.map(({ l, x, y, label, toExc }) => {
          return (
            <text key={`lbl-${l.id}`} x={x} y={y} textAnchor="middle" className="tabular pointer-events-none text-[11.5px] font-semibold" fill={toExc ? '#ffb3bf' : '#eef0ff'} style={{ fontFamily: 'var(--font-sans)', paintOrder: 'stroke', stroke: '#0b1020', strokeWidth: 4, strokeLinejoin: 'round' }}>
              {label}
            </text>
          );
        })}

      {/* Stage pills */}
      {stages.map((s) => (
        <g key={`pill-${s}`} pointerEvents="none">
          <rect x={STAGE_X[s]! - 12} y={topY - 31} width={24} height={bottomY - topY + 62} rx={12} fill="url(#rm-pill)" opacity={0.5} filter="url(#rm-blur)" />
          <rect x={STAGE_X[s]! - 9} y={topY - 28} width={18} height={bottomY - topY + 56} rx={9} fill="url(#rm-pill-fill)" stroke="url(#rm-pill)" strokeWidth={1.6} />
          <rect x={STAGE_X[s]! - 2} y={topY - 20} width={4} height={bottomY - topY + 40} rx={2} fill="url(#rm-pill)" opacity={0.55} />
        </g>
      ))}

      {/* Nodes */}
      {projection.nodes
        .filter((n) => n.kind !== 'deliver' && n.kind !== 'exception')
        .map((n) => {
          const p = pos(n);
          const c = laneColor(n.lane);
          const sel = selectedId === n.id;
          return (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              className="cursor-pointer outline-none [&:focus-visible>circle.ring]:stroke-[#26bce3]"
              aria-label={`${n.label} on ${PROVIDER_META[n.lane as keyof typeof PROVIDER_META]?.label ?? n.lane}: ${n.count} runs, ${n.active} active, ${n.failed} failed or unknown`}
              onClick={() => onSelectNode(n)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelectNode(n))}
            >
              <title>{`${n.label} · ${PROVIDER_META[n.lane as keyof typeof PROVIDER_META]?.label ?? n.lane}\n${n.count} runs reached · ${n.active} active · ${n.failed} failed/unknown`}</title>
              <circle cx={p.x} cy={p.y} r={16} fill="transparent" />
              {n.active > 0 ? <circle cx={p.x} cy={p.y} r={11} fill="none" stroke={n.waiting > 0 ? '#f3b45a' : c} strokeWidth={1.6} className="node-active" /> : null}
              <circle className="ring" cx={p.x} cy={p.y} r={sel ? 9 : 7.5} fill="#0b1020" stroke={n.failed > 0 && n.active === 0 ? '#f3b45a' : c} strokeWidth={sel ? 2.4 : 1.8} />
              <circle cx={p.x} cy={p.y} r={8} fill={c} opacity={n.count ? 0.5 : 0.15} filter="url(#rm-blur-lg)" />
              <circle cx={p.x} cy={p.y} r={n.count ? 3 : 2} fill={n.count ? '#ffffff' : '#5d6d89'} />
            </g>
          );
        })}

      {/* Deliver */}
      <g
        role="button"
        tabIndex={0}
        className="cursor-pointer outline-none"
        aria-label={`Delivered: ${delivered} runs completed with an approved draft PR proposal`}
        onClick={() => deliverNodes[0] && onSelectNode({ ...deliverNodes[0], runIds: [...new Set(deliverNodes.flatMap((n) => n.runIds))], count: delivered, id: 'deliver' })}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && deliverNodes[0] && (e.preventDefault(), onSelectNode({ ...deliverNodes[0], runIds: [...new Set(deliverNodes.flatMap((n) => n.runIds))], count: delivered, id: 'deliver' }))}
      >
        <title>{`${delivered} runs delivered (approved draft PR proposal recorded)`}</title>
        <circle cx={SINK_X} cy={centerY} r={30} fill="#805cf5" opacity={0.35} filter="url(#rm-blur-lg)" />
        {deliverActive > 0 ? <circle cx={SINK_X} cy={centerY} r={30} fill="none" stroke="#b9a6ff" strokeWidth={1.4} className="node-active" /> : null}
        <circle cx={SINK_X} cy={centerY} r={23} fill="url(#rm-deliver)" stroke="url(#rm-pill)" strokeWidth={2} />
        <path d={`M${SINK_X - 8},${centerY} l5.5,5.5 l10.5,-11`} fill="none" stroke="#ffffff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        <text x={SINK_X} y={centerY + 46} textAnchor="middle" className="tabular fill-[#c3cce0] text-[11.5px]" style={{ fontFamily: 'var(--font-sans)' }}>
          {delivered} delivered
        </text>
      </g>

      {/* Exception */}
      {exception ? (
        <g
          role="button"
          tabIndex={0}
          className="cursor-pointer outline-none"
          aria-label={`Blocked or failed: ${exception.count} runs`}
          onClick={() => onSelectNode(exception)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelectNode(exception))}
        >
          <title>{`${exception.count} runs failed, were denied/cancelled, or are in an unknown state`}</title>
          <circle cx={EXC_X} cy={excY} r={20} fill={EXC_COLOR} opacity={exception.count ? 0.28 : 0.08} filter="url(#rm-blur-lg)" />
          <circle cx={EXC_X} cy={excY} r={13} fill="#1d0f1a" stroke={exception.count ? '#f3b45a' : '#5d6d89'} strokeWidth={1.8} />
          <text x={EXC_X} y={excY + 4.5} textAnchor="middle" className="text-[13px] font-bold" fill={exception.count ? '#f6c98a' : '#5d6d89'}>
            !
          </text>
          <text x={EXC_X} y={excY + 32} textAnchor="middle" className="tabular fill-[#c3cce0] text-[11.5px]" style={{ fontFamily: 'var(--font-sans)', paintOrder: 'stroke', stroke: '#0b1020', strokeWidth: 4 }}>
            Blocked / failed · {exception.count}
          </text>
        </g>
      ) : null}

      {/* Pulses (event-driven, finite) */}
      {pulses.map((p) =>
        p.kind === 'travel' && p.d ? (
          <TravelPulse key={p.id} d={p.d} color={p.color} onDone={() => removePulse(p.id)} />
        ) : p.at ? (
          <PingPulse key={p.id} at={p.at} color={p.color} reduced={reduced} onDone={() => removePulse(p.id)} />
        ) : null,
      )}
    </svg>
  );
}

function PingPulse({ at, color, reduced, onDone }: { at: Pt; color: string; reduced: boolean; onDone: () => void }) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => doneRef.current(), reduced ? 1400 : 800);
    return () => clearTimeout(t);
  }, [reduced]);
  return reduced ? (
    // Reduced motion: a static marker ring instead of motion.
    <g pointerEvents="none">
      <circle cx={at.x} cy={at.y} r={13} fill="none" stroke={color} strokeWidth={2.4} />
      <circle cx={at.x + 13} cy={at.y - 13} r={3} fill={color} />
    </g>
  ) : (
    <circle cx={at.x} cy={at.y} r={9} fill="none" stroke={color} strokeWidth={2} className="node-ping" pointerEvents="none" />
  );
}

export const RoutingMap = memo(RoutingMapImpl);
