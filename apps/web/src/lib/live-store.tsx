'use client';

import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Approval, Host, RunEvent, StreamEnvelope } from '@chaosmos/contracts';
import { applyEvent, emptyRun } from '@chaosmos/orchestration';
import { api, type Meta, type OverviewSnapshot, type RunSummary } from './api';

/**
 * Client-side live ledger: one overview snapshot, then the SSE tail.
 * Events are deduped on the global cursor and folded through the same
 * reducer the control plane uses, so the browser can never invent a status.
 */

export type Connection = 'loading' | 'live' | 'reconnecting' | 'error';

export interface LiveState {
  connection: Connection;
  error?: string;
  windowHours: number;
  cursor: number;
  generatedAt?: string;
  runs: Record<string, RunSummary>;
  approvals: Approval[];
  hosts: Host[];
  recent: StreamEnvelope[];
  costEvents: RunEvent[];
  meta?: Meta;
  lastEventAt?: number;
}

const INITIAL: LiveState = { connection: 'loading', windowHours: 168, cursor: 0, runs: {}, approvals: [], hosts: [], recent: [], costEvents: [] };
const RECENT_CAP = 120;

export class LiveStore {
  private state: LiveState = INITIAL;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(env: StreamEnvelope) => void>();
  private es?: EventSource;
  private queue: StreamEnvelope[] = [];
  private flushTimer?: number;
  private hostTimer?: number;
  private approvalsTimer?: number;
  private started = false;

  getSnapshot = () => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  onEvent(l: (env: StreamEnvelope) => void) {
    this.eventListeners.add(l);
    return () => {
      this.eventListeners.delete(l);
    };
  }

  private set(patch: Partial<LiveState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  start(windowHours: number) {
    if (this.started && windowHours === this.state.windowHours) return;
    this.started = true;
    this.stopStream();
    this.set({ windowHours, connection: this.state.cursor ? 'reconnecting' : 'loading' });
    void this.load(windowHours);
    void this.refreshMeta();
    if (!this.hostTimer) this.hostTimer = window.setInterval(() => void this.refreshHosts(), 10_000);
  }

  async load(windowHours = this.state.windowHours) {
    try {
      const snap = await api<OverviewSnapshot>(`/overview?windowHours=${windowHours}`);
      const runs: Record<string, RunSummary> = {};
      for (const r of snap.runs) runs[r.runId] = r;
      this.set({
        runs,
        approvals: snap.approvals,
        hosts: snap.hosts,
        recent: snap.recentEvents,
        costEvents: snap.costEvents,
        cursor: snap.cursor,
        generatedAt: snap.generatedAt,
        windowHours: snap.windowHours,
        error: undefined,
      });
      this.connect(snap.cursor);
    } catch (e) {
      this.set({ connection: 'error', error: (e as Error).message });
      window.setTimeout(() => void this.load(windowHours), 4000);
    }
  }

  private connect(after: number) {
    this.stopStream();
    const es = new EventSource(`/api/v1/stream?after=${after}`);
    this.es = es;
    es.addEventListener('open', () => this.set({ connection: 'live' }));
    es.addEventListener('ready', () => this.set({ connection: 'live' }));
    es.addEventListener('run-event', (e) => {
      try {
        this.queue.push(JSON.parse((e as MessageEvent).data) as StreamEnvelope);
        if (!this.flushTimer) this.flushTimer = window.setTimeout(() => this.flush(), 60);
      } catch {
        /* ignore malformed frame */
      }
    });
    es.addEventListener('error', () => {
      // EventSource reconnects by itself and resends Last-Event-ID; the server
      // replays strictly after it, so nothing is lost or duplicated.
      this.set({ connection: es.readyState === EventSource.CLOSED ? 'error' : 'reconnecting' });
    });
  }

  private flush() {
    this.flushTimer = undefined;
    const batch = this.queue.sort((a, b) => a.cursor - b.cursor);
    this.queue = [];
    let { cursor } = this.state;
    const runs = { ...this.state.runs };
    const recent = [...this.state.recent];
    const costEvents = [...this.state.costEvents];
    const fresh: StreamEnvelope[] = [];
    let approvalsTouched = false;
    for (const env of batch) {
      if (env.cursor <= cursor) continue;
      cursor = env.cursor;
      const e = env.event;
      const prev = runs[e.runId] ?? ({ ...emptyRun(e.runId), projectId: '', mode: e.simulated ? 'simulated' : 'live', goal: String(e.payload.goal ?? '') } as RunSummary);
      const next = applyEvent(prev, e);
      runs[e.runId] = { ...next, projectId: prev.projectId, mode: prev.mode, goal: next.goal ?? prev.goal };
      recent.unshift(env);
      if (e.type === 'cost.observed') costEvents.push(e);
      if (e.type.startsWith('approval.')) approvalsTouched = true;
      fresh.push(env);
    }
    if (!fresh.length) return;
    this.set({ runs, recent: recent.slice(0, RECENT_CAP), costEvents, cursor, lastEventAt: Date.now(), connection: 'live' });
    for (const env of fresh) for (const l of this.eventListeners) l(env);
    if (approvalsTouched) this.scheduleApprovals();
  }

  private scheduleApprovals() {
    if (this.approvalsTimer) window.clearTimeout(this.approvalsTimer);
    this.approvalsTimer = window.setTimeout(() => void this.refreshApprovals(), 150);
  }

  async refreshApprovals() {
    try {
      const { approvals } = await api<{ approvals: Approval[] }>('/approvals?status=pending');
      this.set({ approvals });
    } catch {
      /* keep last known */
    }
  }

  async refreshHosts() {
    try {
      const { hosts } = await api<{ hosts: Host[] }>('/hosts');
      this.set({ hosts });
    } catch {
      /* keep last known; heartbeat freshness is shown per host */
    }
  }

  async refreshMeta() {
    try {
      this.set({ meta: await api<Meta>('/meta') });
    } catch {
      /* meta is advisory */
    }
  }

  private stopStream() {
    this.es?.close();
    this.es = undefined;
  }
}

const LiveContext = createContext<LiveStore | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const ref = useRef<LiveStore | null>(null);
  if (!ref.current) ref.current = new LiveStore();
  useEffect(() => {
    ref.current!.start(168);
  }, []);
  return <LiveContext.Provider value={ref.current}>{children}</LiveContext.Provider>;
}

export function useLiveStore(): LiveStore {
  const s = useContext(LiveContext);
  if (!s) throw new Error('useLiveStore outside LiveProvider');
  return s;
}

export function useLive(): LiveState {
  const store = useLiveStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => INITIAL);
}

export function useLiveEvents(listener: (env: StreamEnvelope) => void) {
  const store = useLiveStore();
  const ref = useRef(listener);
  ref.current = listener;
  useEffect(() => store.onEvent((env) => ref.current(env)), [store]);
}
