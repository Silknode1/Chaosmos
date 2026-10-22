'use client';

import { useMemo } from 'react';
import { useLive } from '@/lib/live-store';
import { relTime } from '@/lib/format';

export interface Alert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  href: string;
  color: string;
  at?: string;
}

/**
 * Alerts are derived, never authored: blocked work and disconnected hosts
 * outrank everything else (BLUEPRINT §Interaction model).
 */
export function useAlerts(): Alert[] {
  const { runs, approvals, hosts } = useLive();
  return useMemo(() => {
    const out: Alert[] = [];
    const now = Date.now();
    for (const h of hosts) {
      if (h.status === 'disconnected' || h.status === 'stale') {
        out.push({
          id: `host-${h.id}`,
          severity: h.status === 'disconnected' ? 'critical' : 'warning',
          title: `${h.name} ${h.status === 'stale' ? 'heartbeat is stale' : 'is disconnected'}`,
          detail: `Last heartbeat ${relTime(h.lastHeartbeatAt)} · in-flight steps stay unknown until reconciled`,
          href: '/fleet',
          color: h.status === 'disconnected' ? '#f16c81' : '#f3b45a',
          at: h.lastHeartbeatAt,
        });
      }
    }
    for (const r of Object.values(runs)) {
      if (r.status === 'unknown') {
        out.push({ id: `unk-${r.runId}`, severity: 'critical', title: 'Run state unknown after host loss', detail: `${r.goal} · ${r.runId}`, href: `/runs/${r.runId}`, color: '#8fa3c7', at: r.lastEventAt });
      }
    }
    for (const a of approvals) {
      const left = Date.parse(a.expiresAt) - now;
      out.push({
        id: `apr-${a.id}`,
        severity: left < 10 * 60_000 ? 'warning' : 'info',
        title: `Approval needed: ${a.operation.replace(/_/g, ' ')}`,
        detail: `${a.resource} · waiting ${relTime(a.requestedAt).replace(' ago', '')} · expires ${relTime(a.expiresAt)}`,
        href: `/approvals?id=${a.id}`,
        color: '#f3b45a',
        at: a.requestedAt,
      });
    }
    const dayAgo = now - 86_400_000;
    for (const r of Object.values(runs)) {
      if (r.status === 'failed' && r.endedAt && Date.parse(r.endedAt) > dayAgo) {
        out.push({ id: `fail-${r.runId}`, severity: 'warning', title: 'Run failed', detail: `${r.outcomeReason ?? r.goal}`, href: `/runs/${r.runId}`, color: '#f16c81', at: r.endedAt });
      }
    }
    const rank = { critical: 0, warning: 1, info: 2 };
    return out.sort((a, b) => rank[a.severity] - rank[b.severity] || (b.at ?? '').localeCompare(a.at ?? ''));
  }, [runs, approvals, hosts]);
}
