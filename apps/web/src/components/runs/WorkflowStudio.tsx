'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, Lock, PencilRuler } from 'lucide-react';
import { emptyRun, PARALLEL_CODE_REVIEW, validateWorkflow } from '@chaosmos/orchestration';
import { Card, CardHeader, cx, PageHeader, ProviderMark, StatusChip } from '@/components/ui/primitives';
import { RunDag } from './RunDetailView';

export function WorkflowStudio() {
  const def = PARALLEL_CODE_REVIEW;
  const issues = useMemo(() => validateWorkflow(def), [def]);
  const [selected, setSelected] = useState<string | undefined>('implementation');
  const step = def.steps.find((s) => s.id === selected);
  return (
    <>
      <PageHeader
        title="Workflow Studio"
        sub="Published workflow versions are immutable; runs reference an exact version. Editing (React Flow canvas, typed inspector, simulated test runs) is the next Studio milestone."
        right={<StatusChip tone="info" label="1 published workflow" />}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader
            title={def.name}
            sub={`${def.id} · v${def.version} · published · maxParallelSteps ${def.concurrency.maxParallelSteps}`}
            right={
              <span className="flex items-center gap-1.5 rounded-lg border border-line-soft px-2.5 py-1 text-[12px] text-muted" title="The visual editor is not built yet">
                <Lock size={13} /> Read-only
              </span>
            }
          />
          <div className="px-5 pb-5">
            <RunDag projection={emptyRun('preview')} workflow={def} selected={selected} onSelect={setSelected} />
            <div className={cx('mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-[12.5px]', issues.length ? 'border-danger/40 bg-danger/10 text-[#ffb3bf]' : 'border-success/30 bg-success/[0.07] text-[#7bf0d5]')}>
              <CheckCircle2 size={15} />
              {issues.length ? `${issues.length} validation issue(s)` : 'Validator: no cycles, no unknown dependencies, every external write is gated, deploys forbidden, parallelism bounded.'}
            </div>
            <div className="scrollbar-thin mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-line-soft text-[11px] tracking-[0.06em] text-faint uppercase">
                  <th className="py-2 font-medium">Step</th>
                  <th className="py-2 font-medium">Type</th>
                  <th className="py-2 font-medium">Needs</th>
                  <th className="py-2 font-medium">Side effect</th>
                  <th className="py-2 font-medium">Gate</th>
                </tr>
              </thead>
              <tbody>
                {def.steps.map((s) => (
                  <tr key={s.id} onClick={() => setSelected(s.id)} className={cx('cursor-pointer border-b border-line-soft/60', selected === s.id && 'bg-white/[0.03]')}>
                    <td className="py-2.5">
                      <span className="flex items-center gap-2">
                        {s.provider ? <ProviderMark provider={s.provider} size={18} /> : <span className="h-[18px] w-[18px]" />}
                        <span className="text-ink">{s.label}</span>
                        <code className="font-mono text-[10.5px] text-faint">{s.id}</code>
                      </span>
                    </td>
                    <td className="py-2.5 font-mono text-[11.5px] text-muted">{s.type}</td>
                    <td className="py-2.5 font-mono text-[11.5px] text-muted">{s.needs.join(', ') || '—'}</td>
                    <td className="py-2.5 font-mono text-[11.5px] text-muted">{s.sideEffectClass}</td>
                    <td className="py-2.5 font-mono text-[11.5px] text-muted">{s.requiresApproval ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={step ? `Inspector · ${step.label}` : 'Inspector'} />
            <pre className="scrollbar-thin mx-5 mb-5 overflow-x-auto rounded-xl border border-line-soft bg-inset p-3 font-mono text-[11.5px] leading-relaxed text-[#cfe3ff]">{JSON.stringify(step, null, 2)}</pre>
          </Card>
          <Card>
            <CardHeader title="Planned editor" icon={<PencilRuler size={15} className="text-lavender" />} />
            <ul className="space-y-1.5 px-5 pb-5 text-[12.5px] text-muted">
              <li>• React Flow canvas: prompt, agent, fork, condition, test, approval, artifact, PR nodes</li>
              <li>• Typed inspector bound to the same Zod schema used by the validator</li>
              <li>• “Test with simulated agents” sandbox, clearly separated from live monitor</li>
              <li>• Publish creates a new immutable version — never edits a published one</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
