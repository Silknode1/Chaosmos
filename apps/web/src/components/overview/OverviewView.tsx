'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Info, Pause, Play, Radio, Rewind, SkipBack, SkipForward } from 'lucide-react';
import type { RunEvent, StreamEnvelope } from '@chaosmos/contracts';
import { applyEvent, emptyRun, type RunProjection } from '@chaosmos/orchestration';
import { computeKpis, projectRouting, type RoutingLink, type RoutingNode } from '@chaosmos/telemetry';
import { api, type RunSummary } from '@/lib/api';
import { useDirection } from '@/lib/direction';
import { clock, humanize } from '@/lib/format';
import { PROVIDER_META } from '@/lib/providers';
import { useLive, useLiveStore } from '@/lib/live-store';
import { ApprovalPanel } from '@/components/approvals/ApprovalPanel';
import { Button, Card, CardHeader, cx, Drawer, PageHeader, Segmented, SimBadge } from '@/components/ui/primitives';
import { ForgeOverview } from '@/components/directions/ForgeOverview';
import { SynapseOverview } from '@/components/directions/SynapseOverview';
import { AgentHealthCard, AlertsActivityCard, ApprovalQueueCard, CostPulseCard, KpiRow, MapInspector, VerticalDag } from './panels';
import { RoutingMap } from './RoutingMap';

const WINDOWS = [
  { value: '24h', hours: 24, label: '24h' },
  { value: '7d', hours: 168, label: '7d' },
  { value: '30d', hours: 720, label: '30d' },
] as const;
type WindowKey = (typeof WINDOWS)[number]['value'];

function useReplay(active: boolean, windowHours: number) {
  const [events, setEvents] = useState<StreamEnvelope[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<'1' | '4' | '16' | '64'>('4');
  const [error, setError] = useState<string | null>(null);
  const listeners = useRef(new Set<(e: RunEvent) => void>());
  const cache = useRef<{ idx: number; map: Map<string, RunProjection> }>({ idx: 0, map: new Map() });

  useEffect(() => {
    if (!active) {
      setPlaying(false);
      return;
    }
    const since = new Date(Date.now() - windowHours * 3_600_000).toISOString();
    setEvents(null);
    setError(null);
    cache.current = { idx: 0, map: new Map() };
    api<{ events: StreamEnvelope[] }>(`/events?since=${encodeURIComponent(since)}&limit=10000`)
      .then((r) => {
        // Replay groups by run in ledger order; include each run's pre-window history
        // only through the window itself (the scrubber is over persisted events).
        setEvents(r.events);
        setIdx(Math.min(r.events.length, Math.round(r.events.length * 0.35)));
      })
      .catch((e) => setError((e as Error).message));
  }, [active, windowHours]);

  const runs = useMemo(() => {
    if (!events) return [] as RunProjection[];
    let st = cache.current;
    if (idx < st.idx) st = { idx: 0, map: new Map() };
    for (let i = st.idx; i < idx; i++) {
      const e = events[i]!.event;
      st.map.set(e.runId, applyEvent(st.map.get(e.runId) ?? emptyRun(e.runId), e));
    }
    st.idx = idx;
    cache.current = st;
    return [...st.map.values()];
  }, [events, idx]);

  useEffect(() => {
    if (!playing || !events) return;
    const t = window.setInterval(() => setIdx((i) => (i >= events.length ? i : i + 1)), 650 / Number(speed));
    return () => window.clearInterval(t);
  }, [playing, speed, events]);

  useEffect(() => {
    if (events && idx >= events.length) setPlaying(false);
  }, [idx, events]);

  const lastIdx = useRef(idx);
  useEffect(() => {
    if (playing && events && idx === lastIdx.current + 1) {
      const e = events[idx - 1]?.event;
      if (e) for (const l of listeners.current) l(e);
    }
    lastIdx.current = idx;
  }, [idx, playing, events]);

  const subscribe = useCallback((l: (e: RunEvent) => void) => {
    listeners.current.add(l);
    return () => {
      listeners.current.delete(l);
    };
  }, []);

  return { events, idx, setIdx, playing, setPlaying, speed, setSpeed, runs, subscribe, error, current: events && idx > 0 ? events[idx - 1] : undefined };
}

export function OverviewView() {
  const { direction } = useDirection();
  if (direction === 'forge') return <ForgeOverview />;
  if (direction === 'synapse') return <SynapseOverview />;
  return <AetherOpsOverview />;
}

function AetherOpsOverview() {
  const live = useLive();
  const store = useLiveStore();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const mode = params.get('mode') === 'replay' ? 'replay' : 'live';
  const windowKey = (WINDOWS.find((w) => w.value === params.get('window'))?.value ?? '7d') as WindowKey;
  const windowHours = WINDOWS.find((w) => w.value === windowKey)!.hours;

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (v === null) next.delete(k);
    else next.set(k, v);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  useEffect(() => {
    store.start(windowHours);
  }, [store, windowHours]);

  const replay = useReplay(mode === 'replay', windowHours);
  const liveRuns = useMemo(() => Object.values(live.runs), [live.runs]);
  const scopeRuns: RunProjection[] = mode === 'replay' ? replay.runs : liveRuns;
  const projection = useMemo(() => projectRouting(scopeRuns), [scopeRuns]);
  const kpis = useMemo(() => computeKpis(scopeRuns, windowKey), [scopeRuns, windowKey]);
  const liveSubscribe = useCallback((l: (e: RunEvent) => void) => store.onEvent((env) => l(env.event)), [store]);

  const [inspect, setInspect] = useState<{ node?: RoutingNode; link?: RoutingLink } | null>(null);
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const selectNode = useCallback((n: RoutingNode) => setInspect({ node: n }), []);
  const selectLink = useCallback((l: RoutingLink) => setInspect({ link: l }), []);

  const laneTotals = projection.lanes.map((lane) => ({
    lane,
    count: new Set(projection.nodes.filter((n) => n.lane === lane && n.kind === 'step').flatMap((n) => n.runIds)).size,
  }));
  const exception = projection.nodes.find((n) => n.kind === 'exception');
  const inspectTitle = inspect?.node
    ? inspect.node.kind === 'exception'
      ? 'Blocked / failed runs'
      : inspect.node.kind === 'deliver' || inspect.node.id === 'deliver'
        ? 'Delivered runs'
        : `${inspect.node.label} · ${PROVIDER_META[inspect.node.lane as keyof typeof PROVIDER_META]?.label ?? inspect.node.lane}`
    : 'Routing transition';

  return (
    <>
      <PageHeader
        title="Mission Control"
        sub="Monitor routing, approvals, cost provenance and agent health across your hosts."
        right={
          <Button variant="primary" href="/missions/new" className="px-5">
            New mission <ArrowRight size={16} />
          </Button>
        }
      />

      <KpiRow kpis={kpis} replay={mode === 'replay'} />

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ApprovalQueueCard onOpen={setApprovalId} className="xl:col-start-2 xl:row-start-1" />

        <Card className="min-w-0 xl:col-start-1 xl:row-span-2 xl:row-start-1" aria-labelledby="map-title" style={{ borderRadius: 'var(--radius-graph)' }}>
          <CardHeader
            id="map-title"
            title={
              <>
                Workflow routing map
                <span title="Ribbon width = number of runs in the selected window that made this transition. Labels are shares of runs that reached the source step; below 3 runs the raw count is shown instead of a percentage." className="text-faint">
                  <Info size={14} />
                </span>
              </>
            }
            sub={
              mode === 'replay' ? (
                <span className="text-[#f6c98a]">Replaying persisted events — derived state as of {replay.current ? clock(replay.current.event.occurredAt) : 'start'}</span>
              ) : (
                <>
                  parallel-code-review · {projection.totalRuns} runs · last {windowKey}
                </>
              )
            }
            right={
              <>
                <Segmented label="Time window" value={windowKey} onChange={(v) => setParam('window', v)} options={WINDOWS.map((w) => ({ value: w.value, label: w.label }))} />
                <Segmented
                  label="Live or replay"
                  value={mode}
                  onChange={(v) => setParam('mode', v === 'live' ? null : v)}
                  options={[
                    {
                      value: 'live',
                      label: (
                        <span className="flex items-center gap-1.5">
                          <Radio size={12} className={mode === 'live' ? 'text-success' : ''} /> Live
                        </span>
                      ),
                    },
                    {
                      value: 'replay',
                      label: (
                        <span className="flex items-center gap-1.5">
                          <Rewind size={12} /> Replay
                        </span>
                      ),
                    },
                  ]}
                />
              </>
            }
          />
          <div className="hidden px-3 md:block">
            {mode === 'replay' && !replay.events ? (
              <div className="grid h-[360px] place-items-center text-sm text-muted">{replay.error ?? 'Loading persisted events…'}</div>
            ) : (
              <RoutingMap projection={projection} subscribe={mode === 'replay' ? replay.subscribe : liveSubscribe} onSelectNode={selectNode} onSelectLink={selectLink} selectedId={inspect?.node?.id ?? inspect?.link?.id} />
            )}
          </div>
          <div className="md:hidden">
            <VerticalDag projection={projection} onSelect={selectNode} />
          </div>

          {mode === 'replay' && replay.events ? (
            <div className="mx-3 mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-warning/25 bg-warning/[0.05] px-3 py-2.5">
              <Button size="sm" variant="ghost" aria-label="Step back" onClick={() => replay.setIdx(Math.max(0, replay.idx - 1))}>
                <SkipBack size={14} />
              </Button>
              <Button size="sm" variant="outline" aria-label={replay.playing ? 'Pause replay' : 'Play replay'} onClick={() => replay.setPlaying(!replay.playing)}>
                {replay.playing ? <Pause size={14} /> : <Play size={14} />}
                {replay.playing ? 'Pause' : 'Play'}
              </Button>
              <Button size="sm" variant="ghost" aria-label="Step forward" onClick={() => replay.setIdx(Math.min(replay.events!.length, replay.idx + 1))}>
                <SkipForward size={14} />
              </Button>
              <input
                type="range"
                min={0}
                max={replay.events.length}
                value={replay.idx}
                onChange={(e) => {
                  replay.setPlaying(false);
                  replay.setIdx(Number(e.target.value));
                }}
                aria-label="Replay position"
                className="min-w-[160px] flex-1 accent-[#f3b45a]"
              />
              <Segmented label="Replay speed" value={replay.speed} onChange={replay.setSpeed} options={(['1', '4', '16', '64'] as const).map((s) => ({ value: s, label: `${s}×` }))} />
              <span className="tabular w-full font-mono text-[11px] text-muted sm:w-auto">
                event {replay.idx}/{replay.events.length}
                {replay.current ? ` · ${humanize(replay.current.event.type)} · ${replay.current.event.runId}` : ''}
              </span>
            </div>
          ) : null}

          <div className="mx-3 mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line-soft bg-inset/50 px-4 py-2.5">
            {laneTotals.map(({ lane, count }) => (
              <button key={lane} onClick={() => setInspect({ node: { id: `lane-${lane}`, kind: 'step', stage: 'build', lane, label: 'All steps', count, active: 0, failed: 0, waiting: 0, runIds: [...new Set(projection.nodes.filter((n) => n.lane === lane).flatMap((n) => n.runIds))] } })} className="focus-ring flex items-center gap-2 rounded text-[12px]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: PROVIDER_META[lane as keyof typeof PROVIDER_META]?.color, boxShadow: `0 0 10px ${PROVIDER_META[lane as keyof typeof PROVIDER_META]?.color}` }} />
                <span className="text-ink/90">{PROVIDER_META[lane as keyof typeof PROVIDER_META]?.label ?? lane}</span>
                <span className="tabular text-muted">{count}</span>
              </button>
            ))}
            {exception ? (
              <button onClick={() => setInspect({ node: exception })} className="focus-ring flex items-center gap-2 rounded text-[12px]">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-warning" />
                <span className="text-ink/90">Blocked / failed</span>
                <span className="tabular text-muted">{exception.count}</span>
              </button>
            ) : null}
            {kpis.simulatedRuns ? <SimBadge className="ml-auto">{kpis.simulatedRuns === kpis.totalRuns ? 'All runs simulated' : `${kpis.simulatedRuns} simulated`}</SimBadge> : null}
          </div>
        </Card>

        <CostPulseCard events={live.costEvents} days={windowHours >= 720 ? 30 : windowHours >= 168 ? 7 : 2} className="xl:col-start-2 xl:row-span-2 xl:row-start-2" />

        <div className="grid grid-cols-1 min-w-0 gap-4 md:grid-cols-2 xl:col-start-1 xl:row-start-3">
          <AgentHealthCard runs={liveRuns as RunSummary[]} />
          <AlertsActivityCard />
        </div>
      </div>

      <Drawer open={!!inspect} onClose={() => setInspect(null)} title={inspectTitle}>
        {inspect ? <MapInspector target={inspect} projection={projection} runs={mode === 'replay' ? Object.fromEntries(replay.runs.map((r) => [r.runId, { ...r, goal: r.goal ?? r.runId, projectId: '', mode: 'simulated' } as RunSummary])) : live.runs} /> : null}
      </Drawer>
      <Drawer open={!!approvalId} onClose={() => setApprovalId(null)} title="Approval request" width={520}>
        {approvalId ? <ApprovalPanel approvalId={approvalId} /> : null}
      </Drawer>
      <span className={cx('sr-only')} aria-live="polite">
        {live.connection === 'reconnecting' ? 'Event stream reconnecting' : ''}
      </span>
    </>
  );
}
