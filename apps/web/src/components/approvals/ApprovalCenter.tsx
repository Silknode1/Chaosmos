'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Approval } from '@chaosmos/contracts';
import { api } from '@/lib/api';
import { relTime } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import { Card, cx, EmptyState, PageHeader, Segmented, SimBadge, StatusChip } from '@/components/ui/primitives';
import { ApprovalPanel, OperationIcon, operationLabel } from './ApprovalPanel';

export function ApprovalCenter() {
  const live = useLive();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [view, setView] = useState<'pending' | 'decided'>(params.get('view') === 'decided' ? 'decided' : 'pending');
  const [decided, setDecided] = useState<Approval[]>([]);
  const selectedId = params.get('id');

  useEffect(() => {
    if (view !== 'decided') return;
    api<{ approvals: Approval[] }>('/approvals')
      .then((r) => setDecided(r.approvals.filter((a) => a.status !== 'pending')))
      .catch(() => setDecided([]));
  }, [view, live.approvals]);

  const list = view === 'pending' ? live.approvals : decided;
  const current = selectedId ?? list[0]?.id ?? null;
  const select = (id: string) => router.replace(`${pathname}?id=${id}${view === 'decided' ? '&view=decided' : ''}`, { scroll: false });

  return (
    <>
      <PageHeader
        title="Approval Center"
        sub="Exact operation, arguments, host, workspace and risk — decided once, bound to a hash, re-verified by the executing host. Agents can never approve their own requests."
        right={
          <Segmented
            label="Queue"
            size="md"
            value={view}
            onChange={(v) => {
              setView(v);
              router.replace(`${pathname}${v === 'decided' ? '?view=decided' : ''}`, { scroll: false });
            }}
            options={[
              { value: 'pending', label: `Pending ${live.approvals.length}` },
              { value: 'decided', label: 'Decided' },
            ]}
          />
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card className="h-fit">
          <ul className="flex flex-col gap-1.5 p-2">
            {list.length === 0 ? (
              <li>
                <EmptyState icon={<ShieldCheck size={22} />} title={view === 'pending' ? 'Queue is empty' : 'No decisions yet'} body={view === 'pending' ? 'Runs pause here before any external write. Start a simulated mission to see one arrive.' : 'Decided approvals and their audit trail appear here.'} />
              </li>
            ) : null}
            {list.map((a) => (
              <li key={a.id}>
                <button onClick={() => select(a.id)} aria-current={current === a.id} className={cx('focus-ring flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left', current === a.id ? 'bg-raised ring-1 ring-primary/40' : 'hover:bg-white/[0.03]')}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-warning/30 bg-warning/10 text-warning">
                    <OperationIcon op={a.operation} size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-ink">{operationLabel(a.operation)}</span>
                    <span className="block truncate text-[11px] text-muted">
                      {live.runs[a.runId]?.goal ?? a.runId} · {relTime(a.requestedAt)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <StatusChip status={a.status} size="xs" />
                    {a.simulated ? <SimBadge className="scale-90" /> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="min-w-0">{current ? <ApprovalPanel approvalId={current} /> : <EmptyState title="Select a request" body="Choose an approval to see its full context." />}</Card>
      </div>
    </>
  );
}
