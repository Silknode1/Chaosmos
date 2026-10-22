'use client';

import { useState } from 'react';
import { Check, FlaskConical, Lock, Palette, ShieldCheck } from 'lucide-react';
import { api, type Meta } from '@/lib/api';
import { DIRECTIONS, useDirection, type DirectionId } from '@/lib/direction';
import { useLive, useLiveStore } from '@/lib/live-store';
import { Card, CardHeader, cx, KeyValue, PageHeader, SimBadge } from '@/components/ui/primitives';

function DirectionThumb({ id }: { id: DirectionId }) {
  if (id === 'forge')
    return (
      <svg viewBox="0 0 160 90" className="h-full w-full">
        <rect width="160" height="90" fill="#0c0d10" />
        <rect x="6" y="8" width="40" height="76" rx="2" fill="#16181d" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} x="10" y={14 + i * 11} width={30 - (i % 3) * 6} height="4" rx="1" fill={i === 1 ? '#f3b45a' : '#2a2e36'} />
        ))}
        <rect x="52" y="8" width="50" height="76" rx="2" fill="#08090b" stroke="#2a2e36" />
        <rect x="106" y="8" width="48" height="76" rx="2" fill="#08090b" stroke="#2a2e36" />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={`a${i}`} x="56" y={14 + i * 9} width={20 + ((i * 13) % 24)} height="3" rx="1" fill={i % 3 === 0 ? '#7ee0b6' : '#4a4d55'} />
        ))}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <rect key={`b${i}`} x="110" y={14 + i * 9} width={14 + ((i * 17) % 26)} height="3" rx="1" fill={i % 4 === 1 ? '#f3b45a' : '#4a4d55'} />
        ))}
      </svg>
    );
  if (id === 'synapse')
    return (
      <svg viewBox="0 0 160 90" className="h-full w-full">
        <rect width="160" height="90" fill="#05060f" />
        <circle cx="80" cy="45" r="34" fill="none" stroke="#232850" />
        <circle cx="80" cy="45" r="18" fill="none" stroke="#232850" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2;
          return <line key={i} x1="80" y1="45" x2={80 + Math.cos(a) * 34} y2={45 + Math.sin(a) * 34} stroke="#9d8cff" strokeOpacity=".35" />;
        })}
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const a = (i / 8) * Math.PI * 2;
          return <circle key={`n${i}`} cx={80 + Math.cos(a) * 34} cy={45 + Math.sin(a) * 34} r="3" fill={i % 2 ? '#5ee4ff' : '#d4c8ff'} />;
        })}
        <circle cx="80" cy="45" r="6" fill="#9d8cff" />
      </svg>
    );
  return (
    <svg viewBox="0 0 160 90" className="h-full w-full">
      <rect width="160" height="90" fill="#0b1020" />
      <rect x="4" y="6" width="24" height="78" rx="3" fill="#111a2c" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={34 + i * 31} y="6" width="27" height="12" rx="2" fill="#17233a" />
      ))}
      <rect x="34" y="22" width="80" height="44" rx="3" fill="#111a2c" />
      <path d="M40 44 C60 44 60 30 80 30 S100 44 110 44" stroke="#a98bff" strokeWidth="3" fill="none" opacity=".8" />
      <path d="M40 44 C60 44 60 56 80 56 S100 44 110 44" stroke="#26bce3" strokeWidth="3" fill="none" opacity=".8" />
      <rect x="118" y="22" width="38" height="28" rx="3" fill="#111a2c" />
      <rect x="118" y="54" width="38" height="30" rx="3" fill="#111a2c" />
      <rect x="34" y="70" width="80" height="14" rx="3" fill="#111a2c" />
    </svg>
  );
}

export function SettingsView() {
  const { direction, setDirection } = useDirection();
  const { meta } = useLive();
  const store = useLiveStore();
  const [autopilotBusy, setAutopilotBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const toggleAutopilot = async () => {
    if (!meta) return;
    setAutopilotBusy(true);
    setErr(null);
    try {
      await api<{ autopilot: boolean }>('/demo/autopilot', { method: 'POST', json: { enabled: !meta.autopilot } });
      await store.refreshMeta();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setAutopilotBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings" sub="Visual direction, demo simulation controls and the current security posture. Credentials and tokens are never displayed here." />
      <Card className="mb-4">
        <CardHeader title="Visual direction" sub="Three focused directions over the same live data. AetherOps is the implementation baseline." icon={<Palette size={15} className="text-lavender" />} />
        <div className="grid grid-cols-1 gap-3 px-5 pb-5 md:grid-cols-3" role="radiogroup" aria-label="Visual direction">
          {DIRECTIONS.map((d) => (
            <button key={d.id} role="radio" aria-checked={direction === d.id} onClick={() => setDirection(d.id)} className={cx('focus-ring overflow-hidden rounded-xl border text-left transition-colors', direction === d.id ? 'border-primary/60 ring-1 ring-primary/40' : 'border-line-soft hover:border-line')}>
              <div className="aspect-[16/9] border-b border-line-soft">
                <DirectionThumb id={d.id} />
              </div>
              <div className="p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-medium text-ink">{d.name}</span>
                  {direction === d.id ? <Check size={15} className="text-lavender" /> : null}
                </div>
                <div className="text-[11.5px] text-lavender/80">{d.tagline}</div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{d.summary}</p>
              </div>
            </button>
          ))}
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Demo simulation" icon={<FlaskConical size={15} className="text-warning" />} right={<SimBadge>Demo</SimBadge>} />
          <div className="px-5 pb-5">
            <p className="text-[12.5px] leading-relaxed text-muted">The simulation engine emits clearly marked events through the same durable ingest, approval and grant paths that live runs use. Autopilot starts a simulated mission periodically (max 3 active); approvals still wait for you.</p>
            <div className="mt-4 flex items-center justify-between rounded-xl border border-line-soft bg-inset/50 px-4 py-3">
              <div>
                <div className="text-[13px] text-ink">Simulation autopilot</div>
                <div className="text-[11.5px] text-muted">{meta?.autopilot ? 'On — new simulated missions every ~16s' : 'Off'}</div>
              </div>
              <button role="switch" aria-checked={!!meta?.autopilot} aria-label="Simulation autopilot" disabled={!meta || autopilotBusy} onClick={() => void toggleAutopilot()} className={cx('focus-ring relative h-6 w-11 rounded-full transition-colors disabled:opacity-50', meta?.autopilot ? 'bg-warning' : 'bg-white/15')}>
                <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left]', meta?.autopilot ? 'left-[22px]' : 'left-0.5')} />
              </button>
            </div>
            {err ? <p className="mt-2 text-[12px] text-danger">{err}</p> : null}
          </div>
        </Card>
        <Card>
          <CardHeader title="Execution & security posture" icon={<ShieldCheck size={15} className="text-success" />} />
          <div className="px-5 pb-5">
            <KeyValue
              items={[
                ['Live execution', meta?.realExecutionEnabled ? <span key="l" className="text-warning">enabled</span> : <span key="l" className="flex items-center gap-1.5"><Lock size={13} /> disabled (ENABLE_REAL_EXECUTION=false)</span>],
                ['Control plane auth', 'Owner token held server-side by the web proxy; browser never sees it'],
                ['Mutations', 'Same-origin only (CSRF check in proxy) + idempotency keys'],
                ['Host auth', 'One-time enrollment ticket → hashed, revocable host credential'],
                ['Approvals', 'Hash-bound, single-use grants re-verified at execution'],
                ['Database', meta?.database ?? '—'],
                ['Policy version', <code key="p" className="font-mono text-[11.5px]">{meta?.policyVersion ?? '—'}</code>],
              ]}
            />
            <p className="mt-4 text-[11.5px] leading-relaxed text-faint">Before any non-local exposure: OIDC/passkey owner login, TLS, and private networking (e.g. Tailscale) — a private network alone is not authorization.</p>
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Cost provenance methodology" />
          <ul className="space-y-1.5 px-5 pb-5 text-[12.5px] text-muted">
            <li>• <span className="text-ink">billed</span> — a vendor-reported charge for the run. Simulated events can never be billed (rejected at ingest).</li>
            <li>• <span className="text-ink">estimated</span> — a documented estimate, e.g. Claude Code&apos;s <code className="font-mono">total_cost_usd</code>, which its docs describe as a client-side estimate.</li>
            <li>• <span className="text-ink">unknown</span> — the provider exposes no trustworthy per-run usage. Counted, never summed as $0.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}

export type { Meta };
