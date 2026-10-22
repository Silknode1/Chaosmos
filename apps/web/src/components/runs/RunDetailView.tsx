'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Ban, Copy, FileText, GitCompareArrows, Pause, Play, Rewind, Terminal, TestTube2 } from 'lucide-react';
import type { Artifact, RunEvent } from '@chaosmos/contracts';
import { reduceEvents, topologicalLayers, type RunProjection, type StepProjection, type WorkflowDefinition } from '@chaosmos/orchestration';
import { api, ApiError, type RunDetail } from '@/lib/api';
import { bytes, clockSeconds, duration, humanize, money, relTime } from '@/lib/format';
import { PROVIDER_META } from '@/lib/providers';
import { useLiveStore } from '@/lib/live-store';
import { ApprovalPanel } from '@/components/approvals/ApprovalPanel';
import { Button, Card, CardHeader, cx, EmptyState, KeyValue, LiveBadge, ProviderMark, Segmented, SimBadge, StatusChip } from '@/components/ui/primitives';

type Tab = 'events' | 'artifacts' | 'diff' | 'tests' | 'approvals' | 'terminal';

export function useRunLedger(runId: string) {
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const lastSeq = useRef(0);

  const reload = useCallback(async () => {
    try {
      const d = await api<RunDetail>(`/runs/${runId}`);
      setDetail(d);
      return d;
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? 'Run not found' : (e as Error).message);
      return null;
    }
  }, [runId]);

  useEffect(() => {
    let es: EventSource | undefined;
    let cancelled = false;
    lastSeq.current = 0;
    setEvents([]);
    (async () => {
      const d = await reload();
      if (!d || cancelled) return;
      const { events: initial } = await api<{ events: RunEvent[] }>(`/runs/${runId}/events?afterSequence=0&limit=5000`);
      if (cancelled) return;
      setEvents(initial);
      lastSeq.current = initial.at(-1)?.sequence ?? 0;
      es = new EventSource(`/api/v1/runs/${runId}/stream?afterSequence=${lastSeq.current}`);
      es.addEventListener('open', () => setStream('live'));
      es.addEventListener('error', () => setStream('reconnecting'));
      es.addEventListener('run-event', (m) => {
        const { event } = JSON.parse((m as MessageEvent).data) as { event: RunEvent };
        if (event.sequence <= lastSeq.current) return;
        lastSeq.current = event.sequence;
        setStream('live');
        setEvents((cur) => [...cur, event]);
        if (event.type === 'artifact.created' || event.type.startsWith('approval.') || event.type.startsWith('run.')) void reload();
      });
    })();
    return () => {
      cancelled = true;
      es?.close();
    };
  }, [runId, reload]);

  return { detail, events, error, stream, reload };
}

function StepNode({ step, def, selected, onSelect }: { step?: StepProjection; def: WorkflowDefinition['steps'][number]; selected: boolean; onSelect: () => void }) {
  const provider = step?.provider ?? def.provider;
  const status = step?.status ?? 'pending';
  const color = provider ? PROVIDER_META[provider].color : '#8fa3c7';
  const active = status === 'running' || status === 'waiting_for_approval';
  const dur = step?.startedAt ? (step.endedAt ? Date.parse(step.endedAt) : Date.now()) - Date.parse(step.startedAt) : null;
  return (
    <button
      onClick={onSelect}
      aria-pressed={selected}
      className={cx(
        'focus-ring relative w-full min-w-[150px] rounded-xl border px-3 py-2.5 text-left transition-colors',
        selected ? 'border-primary/60 bg-raised' : 'border-line-soft bg-raised/40 hover:bg-raised/70',
        status === 'pending' && 'opacity-55',
      )}
      style={active ? { boxShadow: `0 0 0 1px ${color}55, 0 0 22px -6px ${color}` } : undefined}
    >
      <div className="flex items-center gap-2">
        {provider ? <ProviderMark provider={provider} size={20} /> : <span className="grid h-5 w-5 place-items-center rounded-md bg-white/5 text-[10px] text-muted">{def.type === 'tests' ? '✓' : def.type === 'human_approval' ? '⚑' : '⇪'}</span>}
        <span className="truncate text-[13px] font-medium text-ink">{def.label}</span>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <StatusChip status={status === 'pending' ? 'pending_step' : status} label={status === 'pending' ? 'Not reached' : undefined} tone={status === 'pending' ? 'neutral' : undefined} size="xs" />
        <span className="tabular font-mono text-[10.5px] text-faint">{duration(dur)}</span>
      </div>
      {step?.toolCalls ? <div className="mt-1.5 text-[10.5px] text-muted">{step.toolCalls} tool call{step.toolCalls > 1 ? 's' : ''}{step.toolFailures ? ` · ${step.toolFailures} failed` : ''}</div> : null}
    </button>
  );
}

export function RunDag({ projection, workflow, selected, onSelect }: { projection: RunProjection; workflow: WorkflowDefinition; selected?: string; onSelect: (k: string) => void }) {
  const layers = useMemo(() => topologicalLayers(workflow), [workflow]);
  const byId = new Map(workflow.steps.map((s) => [s.id, s]));
  return (
    <div className="scrollbar-thin overflow-x-auto pb-1">
      <ol className="flex min-w-max items-stretch gap-0">
        {layers.map((layer, i) => (
          <li key={i} className="flex items-center">
            <div className="flex flex-col justify-center gap-2">
              {layer.map((id) => (
                <StepNode key={id} def={byId.get(id)!} step={projection.steps[id]} selected={selected === id} onSelect={() => onSelect(id)} />
              ))}
            </div>
            {i < layers.length - 1 ? (
              <svg width="34" height="20" aria-hidden className="mx-1 shrink-0">
                <defs>
                  <linearGradient id={`dag-c-${i}`} x1="0" x2="1">
                    <stop offset="0" stopColor="#805cf5" />
                    <stop offset="1" stopColor="#26bce3" />
                  </linearGradient>
                </defs>
                <path d="M2 10 H28 M23 5 L29 10 L23 15" stroke={`url(#dag-c-${i})`} strokeWidth="1.6" fill="none" strokeLinecap="round" />
              </svg>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function DiffView({ text }: { text: string }) {
  return (
    <pre className="scrollbar-thin overflow-x-auto rounded-xl border border-line-soft bg-inset p-3 font-mono text-[12px] leading-relaxed">
      {text.split('\n').map((line, i) => (
        <div key={i} className={cx('px-1', line.startsWith('+') && !line.startsWith('+++') && 'bg-success/10 text-[#7bf0d5]', line.startsWith('-') && !line.startsWith('---') && 'bg-danger/10 text-[#ffb0bc]', line.startsWith('@@') && 'text-lavender', (line.startsWith('+++') || line.startsWith('---')) && 'text-muted')}>
          {line || ' '}
        </div>
      ))}
    </pre>
  );
}

export function RunDetailView({ runId }: { runId: string }) {
  const params = useSearchParams();
  const { detail, events, error, stream, reload } = useRunLedger(runId);
  const store = useLiveStore();
  const [tab, setTab] = useState<Tab>('events');
  const [selected, setSelected] = useState<string | undefined>();
  const [replay, setReplay] = useState(params.get('replay') === '1');
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cancelState, setCancelState] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (replay && cursor === 0 && events.length) setCursor(Math.min(3, events.length));
  }, [replay, events.length, cursor]);
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setCursor((c) => (c >= events.length ? (setPlaying(false), c) : c + 1)), 450);
    return () => clearInterval(t);
  }, [playing, events.length]);

  const projection = useMemo(() => reduceEvents(runId, replay ? events.slice(0, cursor) : events, detail?.workflow ?? undefined), [runId, events, replay, cursor, detail?.workflow]);
  const visibleEvents = replay ? events.slice(0, cursor) : events;

  if (error) return <EmptyState title={error} body={`No durable record for ${runId}.`} action={<Button variant="outline" href="/runs">Back to runs</Button>} />;
  if (!detail) return <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />;

  const run = detail.run;
  const workflow = detail.workflow;
  const terminal = ['succeeded', 'failed', 'cancelled'].includes(projection.status);
  const elapsed = projection.startedAt ? (projection.endedAt ? Date.parse(projection.endedAt) : Date.now()) - Date.parse(projection.startedAt) : null;
  const patch = detail.artifacts.find((a) => a.kind === 'patch');
  const selectedStep = selected ? projection.steps[selected] : undefined;
  const filteredEvents = selected ? visibleEvents.filter((e) => e.payload.stepKey === selected || (selectedStep && e.stepRunId === selectedStep.stepRunId)) : visibleEvents;
  const roles = (detail.config.roles ?? {}) as Record<string, string>;

  const cancel = async () => {
    setCancelState('busy');
    setActionError(null);
    try {
      await api(`/runs/${runId}/cancel`, { method: 'POST', json: {} });
      await reload();
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setCancelState('idle');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/runs" className="focus-ring mb-3 inline-flex items-center gap-1.5 text-[12.5px] text-muted hover:text-ink">
          <ArrowLeft size={14} /> Runs
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <StatusChip status={projection.status} />
              {run.simulated ? <SimBadge /> : <LiveBadge />}
              <span className={cx('text-[11.5px]', stream === 'live' ? 'text-success' : 'text-warning')}>● stream {stream}</span>
            </div>
            <h1 className="font-[family-name:var(--font-display)] text-[24px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-[28px]">{run.goal}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11.5px] text-muted">
              <button className="focus-ring flex items-center gap-1 hover:text-ink" onClick={() => void navigator.clipboard?.writeText(run.id)} title="Copy run id">
                {run.id} <Copy size={11} />
              </button>
              <span>workflow {run.workflowId}@v{run.workflowVersion}</span>
              <span>host {projection.hostId ?? run.hostId ?? '—'}</span>
              <span>elapsed {duration(elapsed)}</span>
              <span>trace {run.correlationId ?? '—'}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" href={`/missions/new?clone=${run.id}`} title="Opens the composer with this run's parameters. Nothing runs until you start it.">
              Clone to composer
            </Button>
            <Button variant="outline" size="sm" href={`/overview?direction=forge&run=${run.id}`}>
              <Terminal size={14} /> Open in Forge
            </Button>
            {!terminal ? (
              cancelState === 'confirm' ? (
                <>
                  <Button variant="danger" size="sm" onClick={() => void cancel()}>
                    Confirm cancel mission
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setCancelState('idle')}>
                    Keep running
                  </Button>
                </>
              ) : (
                <Button variant="danger" size="sm" disabled={cancelState === 'busy'} onClick={() => setCancelState('confirm')}>
                  <Ban size={14} /> Cancel mission
                </Button>
              )
            ) : null}
          </div>
        </div>
        {actionError ? <p className="mt-2 text-[12.5px] text-danger">{actionError}</p> : null}
        {projection.status === 'unknown' ? (
          <p className="mt-3 rounded-xl border border-[#8fa3c7]/30 bg-[#8fa3c7]/[0.07] px-4 py-3 text-[12.5px] text-ink/90">
            Host contact was lost. In-flight steps are <strong>unknown</strong> — not failed, not succeeded. Nothing is retried automatically; the host must reconnect and reconcile before this run can change state.
          </p>
        ) : null}
        {projection.outcomeReason && terminal ? <p className="mt-3 text-[12.5px] text-muted">Outcome: {projection.outcomeReason}</p> : null}
      </div>

      <Card>
        <CardHeader
          title="Execution DAG"
          sub={replay ? `Replay — state after event ${cursor} of ${events.length}` : `Live from ${events.length} persisted events · roles: ${Object.entries(roles).filter(([k]) => detail.workflow?.steps.some((s) => s.role === k) ?? true).map(([k, v]) => `${k}=${v}`).join(', ')}`}
          right={
            <Segmented
              label="Live or replay"
              value={replay ? 'replay' : 'live'}
              onChange={(v) => {
                setReplay(v === 'replay');
                setPlaying(false);
                if (v === 'replay') setCursor(Math.min(3, events.length));
              }}
              options={[
                { value: 'live', label: 'Live' },
                { value: 'replay', label: <span className="flex items-center gap-1"><Rewind size={12} /> Replay</span> },
              ]}
            />
          }
        />
        <div className="px-5 pb-4">
          {workflow ? <RunDag projection={projection} workflow={workflow} selected={selected} onSelect={(k) => setSelected((s) => (s === k ? undefined : k))} /> : <p className="text-muted">Workflow definition unavailable.</p>}
          {replay ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning/25 bg-warning/[0.05] px-3 py-2">
              <Button size="sm" variant="outline" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'Pause' : 'Play'}
              </Button>
              <input type="range" min={0} max={events.length} value={cursor} onChange={(e) => (setPlaying(false), setCursor(Number(e.target.value)))} aria-label="Replay position" className="min-w-[160px] flex-1 accent-[#f3b45a]" />
              <span className="tabular font-mono text-[11px] text-muted">
                #{cursor} {events[cursor - 1] ? `· ${events[cursor - 1]!.type} · ${clockSeconds(events[cursor - 1]!.occurredAt)}` : ''}
              </span>
            </div>
          ) : null}
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="min-w-0">
          <div className="flex flex-wrap items-center gap-1 border-b border-line-soft px-3 pt-3" role="tablist" aria-label="Run detail">
            {(
              [
                ['events', 'Events', visibleEvents.length],
                ['artifacts', 'Artifacts', detail.artifacts.length],
                ['diff', 'Diff', patch ? 1 : 0],
                ['tests', 'Tests', projection.tests ? 1 : 0],
                ['approvals', 'Approvals', detail.approvals.length],
                ['terminal', 'Terminal', null],
              ] as [Tab, string, number | null][]
            ).map(([id, label, n]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx('focus-ring -mb-px rounded-t-lg border-b-2 px-3 py-2 text-[12.5px]', tab === id ? 'border-lavender text-ink' : 'border-transparent text-muted hover:text-ink')}>
                {label}
                {n !== null ? <span className="tabular ml-1.5 text-faint">{n}</span> : null}
              </button>
            ))}
          </div>
          <div className="p-4" role="tabpanel">
            {tab === 'events' ? (
              <>
                {selected ? (
                  <p className="mb-3 text-[12px] text-muted">
                    Filtered to step <span className="text-ink">{humanize(selected)}</span> ·{' '}
                    <button className="text-telemetry hover:underline" onClick={() => setSelected(undefined)}>
                      show all
                    </button>
                  </p>
                ) : null}
                <ol className="flex flex-col">
                  {filteredEvents.map((e) => (
                    <li key={e.id}>
                      <details className="group rounded-lg px-2 py-1.5 hover:bg-white/[0.025]">
                        <summary className="flex cursor-pointer list-none items-center gap-3 text-[12.5px]">
                          <span className="tabular w-8 shrink-0 font-mono text-[10.5px] text-faint">#{e.sequence}</span>
                          <span className="tabular w-[74px] shrink-0 font-mono text-[10.5px] text-muted">{clockSeconds(e.occurredAt)}</span>
                          <ProviderMark provider={e.provider ?? 'core'} size={18} />
                          <span className="font-mono text-[12px] text-ink">{e.type}</span>
                          <span className="truncate text-muted">{typeof e.payload.stepKey === 'string' ? humanize(e.payload.stepKey) : ''}{typeof e.payload.tool === 'string' ? ` · ${e.payload.tool}` : ''}</span>
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-faint">{e.source}</span>
                        </summary>
                        <pre className="scrollbar-thin mt-2 ml-11 overflow-x-auto rounded-lg border border-line-soft bg-inset p-2.5 font-mono text-[11px] text-[#cfe3ff]">{JSON.stringify({ id: e.id, stepRunId: e.stepRunId, hostId: e.hostId, provider: e.provider, simulated: e.simulated, ingestedAt: e.ingestedAt, payload: e.payload }, null, 2)}</pre>
                      </details>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            {tab === 'artifacts' ? <ArtifactList artifacts={detail.artifacts} /> : null}
            {tab === 'diff' ? patch?.preview ? <DiffView text={patch.preview} /> : <EmptyState icon={<GitCompareArrows size={22} />} title="No patch artifact" body="A diff appears when an implementation step records a patch artifact." /> : null}
            {tab === 'tests' ? (
              projection.tests ? (
                <div className="grid grid-cols-3 gap-3">
                  {[
                    ['Total', projection.tests.total, 'text-ink'],
                    ['Passed', projection.tests.passed, 'text-success'],
                    ['Failed', projection.tests.failed, projection.tests.failed ? 'text-danger' : 'text-ink'],
                  ].map(([k, v, c]) => (
                    <div key={k as string} className="rounded-xl border border-line-soft bg-inset/60 p-4">
                      <div className="text-[11.5px] text-muted">{k}</div>
                      <div className={cx('tabular text-[28px] font-semibold', c as string)}>{v}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<TestTube2 size={22} />} title="No test report yet" body="The verify step records a test.completed event with counts." />
              )
            ) : null}
            {tab === 'approvals' ? (
              detail.approvals.length ? (
                <div className="flex flex-col gap-4">
                  {detail.approvals.map((a) => (
                    <div key={a.id} className="rounded-xl border border-line-soft">
                      <ApprovalPanel approvalId={a.id} onDecided={() => void (reload(), store.refreshApprovals())} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No approval requests" body={Object.values(projection.approvals).length ? 'This run carries fixture approvals without stored request records.' : 'Approvals appear when a step needs an external write.'} />
              )
            ) : null}
            {tab === 'terminal' ? (
              <EmptyState
                icon={<Terminal size={22} />}
                title="Terminal output unavailable"
                body={
                  <>
                    No PTY session exists for this run{run.simulated ? ' (simulated runs never start processes)' : ''}. The terminal path — authenticated PTY on the host daemon, scoped WebSocket ticket, ghostty-web as renderer only — is not connected in this build. Structured events above are the authoritative record.
                  </>
                }
              />
            ) : null}
          </div>
        </Card>

        <Card className="h-fit">
          <CardHeader title={selectedStep ? `Step · ${selectedStep.label}` : 'Run summary'} />
          <div className="px-5 pb-5">
            {selectedStep ? (
              <KeyValue
                items={[
                  ['Status', <StatusChip key="s" status={selectedStep.status} size="xs" />],
                  ['Provider', selectedStep.provider ? PROVIDER_META[selectedStep.provider].label : 'Runtime'],
                  ['Step run', <code key="c" className="font-mono text-[11.5px]">{selectedStep.stepRunId}</code>],
                  ['Host', selectedStep.hostId ?? '—'],
                  ['Worktree', selectedStep.worktree ? <code key="w" className="font-mono text-[11.5px]">{selectedStep.worktree}</code> : '—'],
                  ['Attempt', selectedStep.attempt],
                  ['Started', relTime(selectedStep.startedAt)],
                  ['Duration', duration(selectedStep.startedAt ? (selectedStep.endedAt ? Date.parse(selectedStep.endedAt) : Date.now()) - Date.parse(selectedStep.startedAt) : null)],
                  ['Tool calls', `${selectedStep.toolCalls} (${selectedStep.toolFailures} failed)`],
                  ['Exit code', selectedStep.exitCode ?? '—'],
                ]}
              />
            ) : (
              <KeyValue
                items={[
                  ['Mode', run.simulated ? 'Simulated (demo engine)' : 'Live'],
                  ['Project', run.projectId],
                  ['Created', relTime(run.createdAt)],
                  ['Events', `${events.length} (last #${events.at(-1)?.sequence ?? 0})`],
                  ['Artifacts', detail.artifacts.length],
                  ['Tests', projection.tests ? `${projection.tests.passed}/${projection.tests.total} passed` : '—'],
                  ['Est. cost', projection.cost.observations ? `${money(projection.cost.estimated)}${projection.cost.unknownCount ? ` + ${projection.cost.unknownCount} unknown` : ''}${run.simulated ? '' : ' (CLI estimate)'}` : '—'],
                  ...(run.simulated ? [] : [['Paid by', authLabel(String(events.find((e) => e.type === 'run.queued')?.payload.authMethod ?? 'unknown'))] as [string, string]]),
                  ['Billed', projection.cost.billed ? money(projection.cost.billed) : 'none observed'],
                  ...(run.simulated ? [['Scenario', String(detail.config.scenario ?? '—')] as [string, string]] : []),
                ]}
              />
            )}
            <p className="mt-4 text-[11px] leading-relaxed text-faint">Worktrees separate version control, not security. Isolation is enforced by host policy (ADR-0004).</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

function ArtifactList({ artifacts }: { artifacts: Artifact[] }) {
  const [open, setOpen] = useState<string | null>(artifacts[0]?.id ?? null);
  if (!artifacts.length) return <EmptyState icon={<FileText size={22} />} title="No artifacts" body="Plans, patches, reviews and test reports are recorded per step with a SHA-256." />;
  const current = artifacts.find((a) => a.id === open);
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[220px_minmax(0,1fr)]">
      <ul className="flex flex-col gap-1">
        {artifacts.map((a) => (
          <li key={a.id}>
            <button onClick={() => setOpen(a.id)} className={cx('focus-ring w-full rounded-lg px-3 py-2 text-left', open === a.id ? 'bg-raised' : 'hover:bg-white/[0.03]')}>
              <span className="block truncate font-mono text-[12px] text-ink">{a.name}</span>
              <span className="block text-[10.5px] text-muted">
                {a.kind} · {bytes(a.size)} · {relTime(a.createdAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {current ? (
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-faint">
            sha256 {current.sha256.slice(0, 16)}… {current.simulated ? <SimBadge /> : <LiveBadge title="Written by a provider agent on a real host">Agent output</LiveBadge>}
          </div>
          {!current.simulated ? <p className="mb-2 text-[11px] text-muted">Untrusted model output, shown as plain text. Secret-shaped strings were redacted on the host before upload.</p> : null}
          {current.kind === 'patch' ? <DiffView text={current.preview ?? ''} /> : <pre className="scrollbar-thin overflow-x-auto rounded-xl border border-line-soft bg-inset p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-[#d7e4ff]">{current.preview}</pre>}
        </div>
      ) : null}
    </div>
  );
}

function authLabel(method: string): string {
  if (method === 'subscription') return 'CLI subscription plan (not billed per run)';
  if (method === 'api_key') return 'API key (billed per token)';
  return 'unknown';
}
