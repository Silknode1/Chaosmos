'use client';

import { useState } from 'react';
import { Apple, Check, Copy, Cpu, KeyRound, Server, ShieldOff, Terminal, X } from 'lucide-react';
import type { Host } from '@chaosmos/contracts';
import { PROVIDER_IDS } from '@chaosmos/contracts';
import { api } from '@/lib/api';
import { bytes, clock, relTime } from '@/lib/format';
import { PROVIDER_META } from '@/lib/providers';
import { useLive, useLiveStore } from '@/lib/live-store';
import { Button, Card, CardHeader, cx, EmptyState, KeyValue, PageHeader, LiveBadge, ProviderMark, SimBadge, StatusChip } from '@/components/ui/primitives';

function HostCard({ host }: { host: Host }) {
  const store = useLiveStore();
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const revoke = async () => {
    try {
      await api(`/hosts/${host.id}/revoke`, { method: 'POST', json: {} });
      await store.refreshHosts();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setConfirm(false);
    }
  };
  const Icon = host.kind === 'mac' ? Apple : Server;
  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3 p-5 pb-3">
        <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-xl border', host.simulated ? 'border-warning/30 bg-warning/[0.06] text-[#f6c98a]' : 'border-primary/35 bg-primary/10 text-lavender')}>
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[15px] font-medium text-ink">{host.name}</h3>
            <StatusChip status={host.status} size="xs" />
            {host.simulated ? <SimBadge /> : <LiveBadge title="A real enrolled machine reporting real probes">Real</LiveBadge>}
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-muted">
            {host.id} · {host.os}/{host.arch ?? '?'}
          </p>
        </div>
      </div>
      <div className="px-5 pb-4">
        <KeyValue
          items={[
            ['Last heartbeat', host.lastHeartbeatAt ? `${relTime(host.lastHeartbeatAt)} (${clock(host.lastHeartbeatAt)})` : host.simulated ? 'n/a — fixture record' : 'never'],
            ['Enrolled', host.enrolledAt ? clock(host.enrolledAt) : '—'],
            ['Daemon', host.daemonVersion ?? '—'],
            ['Capacity', `${host.maxConcurrent} concurrent agent steps`],
            ['Resources', host.resources?.cpus ? `${host.resources.cpus} CPU · ${bytes(host.resources.memoryBytes ?? 0)} RAM · load ${host.resources.loadAvg1m?.toFixed(2)}` : '—'],
            ...(host.simulated ? [] : [['Execution', host.executionEnabled ? 'Enabled — read-only Claude Code steps' : 'Off — health and capabilities only'] as [string, string], ['Allowlisted', host.projects.length ? host.projects.map((p) => p.name).join(', ') : 'none'] as [string, string]]),
          ]}
        />
        {host.status === 'online' && !host.simulated && !host.executionEnabled ? <p className="mt-3 text-[11.5px] text-muted">Start the daemon with <code className="font-mono text-ink">run --execute</code> and an allowlisted project to accept live jobs.</p> : null}
        {host.status === 'disconnected' && !host.simulated ? <p className="mt-3 text-[11.5px] text-warning">Missed heartbeats. Any in-flight work on this host is unknown until it reconnects and reconciles.</p> : null}
        {err ? <p className="mt-2 text-[12px] text-danger">{err}</p> : null}
      </div>
      {!host.simulated && host.status !== 'revoked' ? (
        <div className="mt-auto flex gap-2 border-t border-line-soft px-5 py-3">
          {confirm ? (
            <>
              <Button size="sm" variant="danger" onClick={() => void revoke()}>
                <ShieldOff size={13} /> Confirm revoke credential
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
              <ShieldOff size={13} /> Revoke enrollment
            </Button>
          )}
        </div>
      ) : null}
    </Card>
  );
}

function EnrollPanel() {
  const [ticket, setTicket] = useState<{ ticket: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cmd = ticket ? `npx tsx apps/host-daemon/src/cli.ts enroll --ticket ${ticket.ticket} && npm run daemon` : '';
  return (
    <Card>
      <CardHeader title="Enroll a host" sub="One-time ticket, valid 15 minutes. The daemon dials out to the control plane; no inbound shell is exposed." icon={<KeyRound size={15} className="text-lavender" />} />
      <div className="px-5 pb-5">
        {ticket ? (
          <>
            <div className="flex items-start gap-2 rounded-xl border border-line-soft bg-inset p-3">
              <code className="flex-1 font-mono text-[11.5px] break-all text-[#cfe3ff]">{cmd}</code>
              <button
                className="focus-ring rounded p-1 text-muted hover:text-ink"
                aria-label="Copy enrollment command"
                onClick={() => {
                  void navigator.clipboard?.writeText(cmd);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
              </button>
            </div>
            <p className="mt-2 text-[11.5px] text-muted">Expires {relTime(ticket.expiresAt)}. Shown once — it is stored only as a hash. Run from the repository root on the machine to enroll.</p>
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setTicket(null)}>
              <X size={13} /> Dismiss
            </Button>
          </>
        ) : (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                setTicket(await api<{ ticket: string; expiresAt: string }>('/hosts/enrollment-tickets', { method: 'POST', json: {} }));
              } catch (e) {
                setErr((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Terminal size={15} /> Create enrollment ticket
          </Button>
        )}
        {err ? <p className="mt-2 text-[12px] text-danger">{err}</p> : null}
      </div>
    </Card>
  );
}

export function FleetView() {
  const { hosts } = useLive();
  const real = hosts.filter((h) => !h.simulated);
  const sim = hosts.filter((h) => h.simulated);
  return (
    <>
      <PageHeader title="Fleet" sub="Hosts, heartbeat freshness and provider capabilities as actually probed. Unknown stays unknown — authentication is never inferred and credentials never leave the host." />
      <Card className="mb-4">
        <CardHeader title="Provider capability matrix" sub="Rows from real host probes: installed binary, version from --version, and sign-in state from the CLI's own status command (readiness and method only). Simulated fixture hosts are excluded." icon={<Cpu size={15} className="text-telemetry" />} />
        {real.length === 0 ? (
          <EmptyState title="No live host enrolled" body="Enroll the host daemon on this Mac to probe Claude Code, Codex, Gemini and Grok CLIs." />
        ) : (
          <div className="scrollbar-thin overflow-x-auto px-2 pb-3">
            <table className="w-full min-w-[760px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-line-soft text-[11px] tracking-[0.06em] text-faint uppercase">
                  <th className="px-3 py-2 font-medium">Provider</th>
                  {real.map((h) => (
                    <th key={h.id} className="px-3 py-2 font-medium">
                      {h.name}
                    </th>
                  ))}
                  <th className="px-3 py-2 font-medium">Modes</th>
                  <th className="px-3 py-2 font-medium">Structured events</th>
                  <th className="px-3 py-2 font-medium">Usage</th>
                </tr>
              </thead>
              <tbody>
                {PROVIDER_IDS.map((p) => {
                  const caps = real.map((h) => h.adapters.find((a) => a.provider === p));
                  const any = caps.find(Boolean);
                  return (
                    <tr key={p} className="border-b border-line-soft/60 last:border-0">
                      <td className="px-3 py-3">
                        <span className="flex items-center gap-2.5">
                          <ProviderMark provider={p} size={24} />
                          <span className="text-ink">{PROVIDER_META[p].label}</span>
                        </span>
                      </td>
                      {caps.map((c, i) => (
                        <td key={i} className="px-3 py-3">
                          {c ? (
                            c.installed ? (
                              <span className="flex flex-col">
                                <StatusChip tone="success" label={`v${c.version ?? '?'}`} size="xs" className="w-fit" />
                                <span className="mt-1 text-[10.5px] text-muted">auth {c.authenticated}{c.authMethod && c.authMethod !== 'unknown' ? ` (${c.authMethod === 'subscription' ? 'subscription' : 'API key'})` : ''} · {c.binaryPath ? c.binaryPath.replace(/^\/Users\/[^/]+/, '~') : ''}</span>
                              </span>
                            ) : (
                              <StatusChip tone="danger" label="Not installed" size="xs" />
                            )
                          ) : (
                            <StatusChip tone="unknown" label="Not reported" size="xs" />
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-3 font-mono text-[11px] text-muted">{any?.supportedModes.join(' · ') ?? '—'}</td>
                      <td className="px-3 py-3 text-muted">{any ? (any.structuredEvents ? 'yes' : 'no') : '—'}</td>
                      <td className="px-3 py-3 text-muted">{any?.tokenUsage ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {real[0]?.adapters.some((a) => a.notes.length) ? (
              <details className="mx-3 mt-2 text-[11.5px] text-muted">
                <summary className="cursor-pointer text-ink/80">Probe notes & documentation sources</summary>
                <ul className="mt-2 space-y-1">
                  {real[0].adapters.flatMap((a) => a.notes.map((n, i) => <li key={`${a.provider}-${i}`}>• <span className="text-ink/80">{PROVIDER_META[a.provider].short}:</span> {n}</li>))}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </Card>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {real.map((h) => (
          <HostCard key={h.id} host={h} />
        ))}
        <EnrollPanel />
        {sim.map((h) => (
          <HostCard key={h.id} host={h} />
        ))}
      </div>
    </>
  );
}
