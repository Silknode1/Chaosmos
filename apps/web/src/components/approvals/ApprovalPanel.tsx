'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, FileCode2, GitPullRequestDraft, ShieldAlert, ShieldX } from 'lucide-react';
import type { Approval } from '@chaosmos/contracts';
import { api, ApiError, type ApprovalDetail } from '@/lib/api';
import { clock, relTime } from '@/lib/format';
import { useLiveStore } from '@/lib/live-store';
import { Button, cx, KeyValue, SimBadge, StatusChip } from '@/components/ui/primitives';

export function operationLabel(op: string): string {
  return op === 'propose_pull_request' ? 'Propose draft pull request' : op.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function OperationIcon({ op, size = 18 }: { op: string; size?: number }) {
  if (op.includes('pull_request')) return <GitPullRequestDraft size={size} />;
  if (op.includes('deploy')) return <ShieldAlert size={size} />;
  return <FileCode2 size={size} />;
}

const RISK_TONE = { low: 'info', medium: 'warning', high: 'danger', critical: 'danger' } as const;

/**
 * Full approval context + decision. The decision posts the argumentsHash the
 * owner is looking at; if the operation changed server-side, it is refused.
 */
export function ApprovalPanel({ approvalId, onDecided }: { approvalId: string; onDecided?: (a: Approval) => void }) {
  const store = useLiveStore();
  const [detail, setDetail] = useState<ApprovalDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'approve_once' | 'deny' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api<ApprovalDetail>(`/approvals/${approvalId}`));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [approvalId]);

  useEffect(() => {
    setConfirm(null);
    setReason('');
    void load();
  }, [load]);

  if (error && !detail) return <p className="p-5 text-sm text-danger">{error}</p>;
  if (!detail) return <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-5 animate-pulse rounded bg-white/5" />)}</div>;
  const a = detail.approval;
  const args = (a.detail.arguments ?? {}) as Record<string, unknown>;
  const descriptor = (a.detail.descriptor ?? {}) as Record<string, unknown>;
  const pending = a.status === 'pending';
  const expired = Date.parse(a.expiresAt) <= Date.now();

  const decide = async (decision: 'approve_once' | 'deny') => {
    setBusy(true);
    setError(null);
    try {
      const { approval } = await api<{ approval: Approval }>(`/approvals/${a.id}/decision`, { method: 'POST', json: { decision, argumentsHash: a.argumentsHash, reason: reason || undefined } });
      await load();
      void store.refreshApprovals();
      setConfirm(null);
      onDecided?.(approval);
    } catch (e) {
      setError(e instanceof ApiError ? `${e.message} (${e.code})` : (e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-warning/30 bg-warning/10 text-warning">
          <OperationIcon op={a.operation} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-ink">{operationLabel(a.operation)}</h3>
            <StatusChip status={a.status} />
            {a.simulated ? <SimBadge /> : null}
          </div>
          <p className="mt-1 text-[12.5px] text-muted">
            Requested by <span className="text-ink">{a.requestedBy}</span> {relTime(a.requestedAt)} for run{' '}
            <Link className="font-mono text-telemetry hover:underline" href={`/runs/${a.runId}`}>
              {a.runId}
            </Link>
          </p>
          {detail.run ? <p className="mt-1 truncate text-[12.5px] text-ink/90">“{detail.run.goal}”</p> : null}
        </div>
      </div>

      <div className="rounded-xl border border-line-soft bg-inset/60 p-4">
        <KeyValue
          items={[
            ['Operation', <code key="o" className="font-mono text-[12px]">{a.operation}</code>],
            ['Target resource', <code key="r" className="font-mono text-[12px]">{a.resource}</code>],
            ['Host', <code key="h" className="font-mono text-[12px]">{String(descriptor.hostId ?? a.hostId ?? '—')}</code>],
            ['Workspace', <code key="w" className="font-mono text-[12px]">{String(descriptor.workspaceId ?? '—')}</code>],
            ['Executing step', <code key="s" className="font-mono text-[12px]">{String(descriptor.stepRunId ?? '—')}</code>],
            ['Risk', <StatusChip key="k" tone={RISK_TONE[a.riskLevel]} label={a.riskLevel} size="xs" />],
            ['Scope', 'Approve once · single-use grant · bound to the exact arguments below'],
            ['Expires', <span key="e" className={cx(expired && pending && 'text-warning')}>{clock(a.expiresAt)} ({relTime(a.expiresAt)})</span>],
            ['Policy', <span key="p" className="font-mono text-[11.5px]">{a.policyVersion}</span>],
          ]}
        />
      </div>

      <div>
        <div className="mb-2 text-[11px] font-medium tracking-[0.08em] text-faint uppercase">Exact arguments</div>
        <pre className="scrollbar-thin overflow-x-auto rounded-xl border border-line-soft bg-inset p-3.5 font-mono text-[12px] leading-relaxed text-[#cfe3ff]">{JSON.stringify(args, null, 2)}</pre>
        <p className="mt-2 font-mono text-[10.5px] break-all text-faint" title="SHA-256 of the canonical operation descriptor. The decision is refused if this changes.">
          argumentsHash {a.argumentsHash}
        </p>
      </div>

      {typeof a.detail.rationale === 'string' ? (
        <p className="rounded-xl border border-primary/25 bg-primary/8 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink/90">
          <ShieldAlert size={14} className="mr-1.5 -mt-0.5 inline text-lavender" />
          {a.detail.rationale}
        </p>
      ) : null}

      {error ? <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[12.5px] text-[#ffb3bf]">{error}</p> : null}

      {pending ? (
        confirm ? (
          <div className="rounded-xl border border-line bg-raised/60 p-4">
            <p className="text-[13px] text-ink">
              {confirm === 'approve_once' ? (
                <>
                  Approve <strong>once</strong>. A single-use grant valid for 10 minutes is issued to the executing host, which re-verifies it before acting.
                </>
              ) : (
                <>Deny this request. The run will not perform the operation and the denial is written to the audit log.</>
              )}
            </p>
            <label className="mt-3 block text-[11.5px] text-muted" htmlFor="decision-reason">
              Reason (optional, audited)
            </label>
            <input id="decision-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="focus-ring mt-1 h-9 w-full rounded-lg border border-line-soft bg-inset px-3 text-[13px] text-ink" />
            <div className="mt-3 flex gap-2">
              <Button variant={confirm === 'approve_once' ? 'success' : 'danger'} disabled={busy} onClick={() => void decide(confirm)}>
                {confirm === 'approve_once' ? <Check size={15} /> : <ShieldX size={15} />}
                {busy ? 'Submitting…' : confirm === 'approve_once' ? 'Confirm approve once' : 'Confirm deny'}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="success" onClick={() => setConfirm('approve_once')} disabled={expired}>
              <Check size={15} /> Approve once
            </Button>
            <Button variant="danger" onClick={() => setConfirm('deny')}>
              <ShieldX size={15} /> Deny
            </Button>
            <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <Clock size={13} /> Time-limited scopes are not offered for external writes.
            </span>
          </div>
        )
      ) : (
        <p className="text-[12.5px] text-muted">
          {a.status === 'granted' ? 'Approved' : a.status === 'denied' ? 'Denied' : 'Expired'} by <span className="text-ink">{a.decidedBy ?? '—'}</span> {relTime(a.decidedAt)}
          {a.reason ? <> · “{a.reason}”</> : null}
        </p>
      )}

      <div>
        <div className="mb-2 text-[11px] font-medium tracking-[0.08em] text-faint uppercase">Audit trail</div>
        {detail.audit.length === 0 ? (
          <p className="text-[12px] text-muted">No decisions recorded yet.</p>
        ) : (
          <ol className="space-y-1.5">
            {detail.audit.map((e) => (
              <li key={e.id} className="flex items-center gap-2 text-[12px]">
                <span className={cx('h-1.5 w-1.5 rounded-full', e.outcome === 'allowed' ? 'bg-success' : 'bg-danger')} />
                <span className="font-mono text-[11px] text-muted">{clock(e.occurredAt)}</span>
                <span className="text-ink">{e.action}</span>
                <span className={e.outcome === 'allowed' ? 'text-[#5fe3c6]' : 'text-[#ff98a8]'}>{e.outcome}</span>
                <span className="truncate text-muted">
                  {e.principal}
                  {e.detail.reason ? ` · ${String(e.detail.reason)}` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
