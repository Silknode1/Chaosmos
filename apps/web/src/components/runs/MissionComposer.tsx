'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FlaskConical, Radio, Rocket, ShieldCheck } from 'lucide-react';
import { PROVIDER_IDS, type MissionInput, type MissionPreflight, type ProviderId, type SimulationScenario } from '@chaosmos/contracts';
import { bindRoles, BUILTIN_WORKFLOWS, topologicalLayers, validateWorkflow } from '@chaosmos/orchestration';
import { api, ApiError, type RunDetail } from '@/lib/api';
import { PROVIDER_META } from '@/lib/providers';
import { useLive } from '@/lib/live-store';
import { readinessFor } from '@/components/overview/panels';
import { Button, Card, CardHeader, cx, LiveBadge, PageHeader, ProviderMark, Segmented, SimBadge } from '@/components/ui/primitives';

interface ProjectOption {
  id: string;
  name: string;
  remote?: string;
  simulated: boolean;
}

const DEMO_PROJECT = 'proj_disposable_demo';
/** The simulator scripts the parallel workflow only; the host runtime runs the live-capable ones. */
const LIVE_WORKFLOWS = [
  { value: 'readonly-plan', label: 'Plan only', hint: 'Read-only: the plan agent writes a plan.' },
  { value: 'plan-implement', label: 'Plan → implement', hint: 'Plan, then edit allowed paths and commit to a local branch; pushing needs your approval.' },
] as const;
type LiveWorkflow = (typeof LIVE_WORKFLOWS)[number]['value'];
const ROLE_LABELS: Record<keyof MissionInput['roles'], string> = { plan: 'Plan', implement: 'Implement (isolated worktree)', review: 'Independent review (isolated worktree)' };

const SCENARIOS: { value: SimulationScenario; label: string; hint: string }[] = [
  { value: 'nominal', label: 'Nominal', hint: 'Plan → parallel implement/review → tests → approval gate' },
  { value: 'step_failure', label: 'Tool failure', hint: 'Implementation patch fails (exit 1); run fails, no auto-retry' },
  { value: 'host_disconnect', label: 'Host disconnect', hint: 'Heartbeat lost mid-build; steps become unknown, never success' },
];

const SIDE_EFFECT_TONE: Record<string, string> = {
  'read-only': 'text-[#7fdcf5] border-telemetry/30 bg-telemetry/[0.07]',
  'repo-write': 'text-[#c4b5ff] border-primary/35 bg-primary/[0.08]',
  'external-write': 'text-[#f6c98a] border-warning/35 bg-warning/[0.08]',
  deploy: 'text-[#ff98a8] border-danger/35 bg-danger/[0.08]',
};

function newKey() {
  return `mission-${crypto.randomUUID()}`;
}

export function MissionComposer() {
  const router = useRouter();
  const params = useSearchParams();
  const { hosts, meta } = useLive();
  const [goal, setGoal] = useState('');
  const [executionMode, setExecutionMode] = useState<'simulated' | 'live'>('simulated');
  const [runMode, setRunMode] = useState<MissionInput['runMode']>('parallel_roles');
  const [hostPreference, setHostPreference] = useState<MissionInput['hostPreference']>('mac');
  const [roles, setRoles] = useState<MissionInput['roles']>({ plan: 'claude', implement: 'codex', review: 'gemini' });
  const [scenario, setScenario] = useState<SimulationScenario>('nominal');
  const [timeoutMinutes, setTimeoutMinutes] = useState(30);
  const [paths, setPaths] = useState('src/, tests/');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; blockers?: string[] } | null>(null);
  const [idemKey] = useState(newKey);
  const [cloned, setCloned] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState(DEMO_PROJECT);
  const [preflight, setPreflight] = useState<MissionPreflight | null>(null);
  const [liveWorkflow, setLiveWorkflow] = useState<LiveWorkflow>('readonly-plan');
  const workflowId = executionMode === 'simulated' ? 'parallel-code-review' : liveWorkflow;
  const liveProjects = projects.filter((p) => !p.simulated);

  useEffect(() => {
    api<{ projects: ProjectOption[] }>('/projects')
      .then((r) => setProjects(r.projects))
      .catch(() => setProjects([]));
  }, []);

  // Each mode has one valid project family: the demo repo for simulation, allowlisted repos for live.
  // Claude Code and Codex have live runners; Claude Code is the live default, Codex is a pick away.
  useEffect(() => {
    if (executionMode === 'live') setRoles((r) => ({ ...r, plan: 'claude', implement: 'claude' }));
  }, [executionMode]);

  useEffect(() => {
    if (executionMode === 'simulated') setProjectId(DEMO_PROJECT);
    else if (!liveProjects.some((p) => p.id === projectId)) setProjectId(liveProjects[0]?.id ?? '');
  }, [executionMode, liveProjects, projectId]);

  useEffect(() => {
    if (executionMode !== 'live') return setPreflight(null);
    let cancelled = false;
    const t = setTimeout(() => {
      api<{ preflight: MissionPreflight }>('/missions/preflight', { method: 'POST', json: { projectId: projectId || 'none', workflowId, roles, hostPreference } })
        .then((r) => !cancelled && setPreflight(r.preflight))
        .catch((e: Error) => !cancelled && setPreflight({ liveCapable: false, blockers: [e.message] }));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [executionMode, projectId, workflowId, roles, hostPreference, hosts]);

  useEffect(() => {
    const clone = params.get('clone');
    if (!clone) return;
    api<RunDetail>(`/runs/${clone}`)
      .then((d) => {
        setGoal(d.run.goal);
        const r = d.config.roles as MissionInput['roles'] | undefined;
        if (r) setRoles(r);
        const sc = d.config.scenario as SimulationScenario | undefined;
        if (sc && SCENARIOS.some((s) => s.value === sc)) setScenario(sc);
        setCloned(clone);
      })
      .catch(() => setCloned(null));
  }, [params]);

  const def = useMemo(() => bindRoles(BUILTIN_WORKFLOWS[workflowId]!, roles), [workflowId, roles]);
  const workflowRoles = useMemo(() => (Object.keys(ROLE_LABELS) as (keyof MissionInput['roles'])[]).filter((r) => def.steps.some((s) => s.role === r)), [def]);
  const gated = def.steps.find((s) => s.requiresApproval);
  const writes = def.steps.some((s) => s.sideEffectClass === 'repo-write');
  const issues = useMemo(() => validateWorkflow(def), [def]);
  const layers = useMemo(() => topologicalLayers(def), [def]);
  const allowedPaths = paths.split(',').map((p) => p.trim()).filter(Boolean);
  const goalOk = goal.trim().length >= 8;
  const liveProviders = useMemo(() => [...new Set(def.steps.flatMap((s) => (s.type === 'agent' && s.provider ? [s.provider] : [])))], [def]);
  // Claude Code's file tools stay in the worktree; Codex's sandbox restricts writes and network, not reads.
  const readScope = liveProviders.includes('codex') ? 'Codex can read files your user can read (its sandbox does not limit reads)' : 'reads stay in the disposable worktree';
  const liveBlocked = executionMode === 'live' && (!preflight || preflight.blockers.length > 0);
  const canStart = goalOk && issues.length === 0 && !busy && !liveBlocked && allowedPaths.length > 0;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const input: MissionInput = { goal: goal.trim(), projectId, workflowId, executionMode, runMode, hostPreference, roles, timeoutMinutes, allowedPaths, scenario };
      const { run } = await api<{ run: { id: string } }>('/missions', { method: 'POST', json: input, idempotencyKey: idemKey });
      router.push(`/runs/${run.id}`);
    } catch (e) {
      const blockers = e instanceof ApiError ? ((e.details as { blockers?: string[] } | undefined)?.blockers ?? undefined) : undefined;
      setError({ message: (e as Error).message, blockers });
      setBusy(false);
    }
  };

  const RoleSelect = ({ role, label }: { role: keyof MissionInput['roles']; label: string }) => (
    <label key={role} className="flex flex-col gap-1.5">
      <span className="text-[12px] text-muted">{label}</span>
      <div className="relative">
        <select
          value={roles[role]}
          onChange={(e) => setRoles((r) => ({ ...r, [role]: e.target.value as ProviderId }))}
          className="focus-ring h-10 w-full appearance-none rounded-lg border border-line-soft bg-inset/70 pr-3 pl-10 text-[13px] text-ink"
        >
          {PROVIDER_IDS.map((p) => {
            const r = readinessFor(hosts, p);
            return (
              <option key={p} value={p}>
                {PROVIDER_META[p].label} — {r.state === 'installed' ? r.label.split(' · ')[0] : r.state === 'missing' ? 'not installed' : 'not probed'}
              </option>
            );
          })}
        </select>
        <span className="pointer-events-none absolute top-2.5 left-2.5">
          <ProviderMark provider={roles[role]} size={20} />
        </span>
      </div>
    </label>
  );

  return (
    <>
      <PageHeader
        title="New mission"
        sub={cloned ? `Cloned from ${cloned}. Parameters are editable; nothing runs until you start it.` : 'Describe one safe coding task. Preview the DAG, side effects and approvals before anything starts.'}
        eyebrow={executionMode === 'simulated' ? <SimBadge>Simulation mode</SimBadge> : <LiveBadge>Live mode</LiveBadge>}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Card>
          <div className="flex flex-col gap-5 p-5">
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-ink">Goal</span>
              <textarea
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="e.g. Add input validation to the checkout form and cover it with tests"
                className="focus-ring resize-y rounded-xl border border-line-soft bg-inset/70 p-3.5 text-[14px] leading-relaxed text-ink placeholder:text-faint"
                aria-invalid={goal.length > 0 && !goalOk}
              />
              <span className={cx('text-[11.5px]', goal.length > 0 && !goalOk ? 'text-warning' : 'text-faint')}>{goal.length > 0 && !goalOk ? 'At least 8 characters' : 'Repository text and agent output are treated as untrusted input.'}</span>
            </label>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Project / repository</span>
                <select className="focus-ring h-10 rounded-lg border border-line-soft bg-inset/70 px-3 text-[13px] text-ink" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project">
                  {executionMode === 'simulated' ? (
                    <option value={DEMO_PROJECT}>Disposable demo repo (simulated)</option>
                  ) : liveProjects.length ? (
                    liveProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (allowlisted on a host)
                      </option>
                    ))
                  ) : (
                    <option value="">No allowlisted repository yet</option>
                  )}
                </select>
                <span className="text-[11px] text-faint">{executionMode === 'live' ? 'Repositories come from each host’s own allowlist; the local path never leaves the host.' : 'Simulation uses a fixture repository; nothing is read or written.'}</span>
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Execution</span>
                <Segmented
                  label="Execution mode"
                  size="md"
                  value={executionMode}
                  onChange={setExecutionMode}
                  options={[
                    { value: 'simulated', label: <span className="flex items-center gap-1.5"><FlaskConical size={13} /> Simulated</span> },
                    { value: 'live', label: <span className="flex items-center gap-1.5"><Radio size={13} /> Live</span>, title: 'Runs a real agent (Claude Code or Codex) on an enrolled host' },
                  ]}
                />
              </div>
            </div>

            {executionMode === 'live' ? (
              preflight && preflight.blockers.length === 0 ? (
                <div className="rounded-xl border border-success/35 bg-success/[0.06] p-4 text-[12.5px]" data-testid="live-ready">
                  <div className="flex items-center gap-2 font-medium text-[#6ee7b7]">
                    <CheckCircle2 size={15} /> Ready to run on {preflight.hostName}
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-ink/85">
                    {liveProviders.includes('claude') ? <li>Claude Code runs headless in a fresh git worktree with file tools only (Read, Glob, Grep{writes && roles.implement === 'claude' ? ', plus Edit/Write when implementing' : ''}) — no shell; prompts are denied, never asked.</li> : null}
                    {liveProviders.includes('codex') ? (
                      <li>
                        Codex runs <span className="font-mono text-ink">codex exec</span> in a fresh git worktree inside its own sandbox — read-only for planning{writes && roles.implement === 'codex' ? ', workspace-write with network off when implementing (it can run local commands such as tests)' : ''}. Plugins, MCP servers, web search and approval prompts are off. Its sandbox limits writes and network, not reads.
                      </li>
                    ) : null}
                    {writes ? (
                      <li>
                        The host commits only if every changed file is under <span className="font-mono text-ink">{allowedPaths.join(', ') || '—'}</span>, onto a local <span className="font-mono text-ink">chaosmos/&lt;run&gt;</span> branch, then runs any checks configured on the host. Pushing waits for your approval.
                      </li>
                    ) : null}
                    <li>
                      Paid by:{' '}
                      {(preflight.providerAuth ?? []).map((a, i) => (
                        <span key={a.provider} className="text-ink">
                          {i > 0 ? '; ' : ''}
                          {PROVIDER_META[a.provider].label}: {a.authMethod === 'subscription' ? 'your subscription plan (uses plan quota, not billed per run)' : a.authMethod === 'api_key' ? 'an API key — billed per token' : 'unknown credential'}
                        </span>
                      ))}
                    </li>
                    <li>{writes ? 'The plan, the diff and a change summary come back as artifacts' : 'The plan comes back as an artifact'}; worktrees are removed afterwards.</li>
                  </ul>
                </div>
              ) : (
                <div className="rounded-xl border border-warning/35 bg-warning/[0.06] p-4 text-[12.5px]" data-testid="live-blockers">
                  <div className="flex items-center gap-2 font-medium text-[#f6c98a]">
                    <AlertTriangle size={15} /> {preflight ? 'Live execution is blocked' : 'Checking hosts…'}
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-ink/85">
                    {(preflight?.blockers ?? meta?.liveBlockers ?? []).map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              )
            ) : null}

            {executionMode === 'live' ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Live workflow</span>
                <Segmented label="Live workflow" size="md" value={liveWorkflow} onChange={setLiveWorkflow} options={LIVE_WORKFLOWS.map((w) => ({ value: w.value, label: w.label, title: w.hint }))} />
                <span className="text-[11px] text-faint">{LIVE_WORKFLOWS.find((w) => w.value === liveWorkflow)?.hint}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Run mode</span>
                <Segmented
                  label="Run mode"
                  value={runMode}
                  onChange={setRunMode}
                  options={[
                    { value: 'parallel_roles', label: 'Parallel roles' },
                    { value: 'single', label: 'Single agent', disabled: true, title: 'Not implemented yet — only the parallel-code-review workflow is published' },
                    { value: 'compare', label: 'Compare', disabled: true, title: 'Not implemented yet — compare mode needs a second published workflow' },
                  ]}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Host preference</span>
                <Segmented
                  label="Host preference"
                  value={hostPreference}
                  onChange={setHostPreference}
                  options={[
                    { value: 'mac', label: 'Mac' },
                    { value: 'cloud', label: 'Cloud' },
                    { value: 'auto', label: 'Auto' },
                  ]}
                />
              </div>
            </div>

            <div className={cx('grid grid-cols-1 gap-4', workflowRoles.length > 1 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
              {workflowRoles.map((role) => RoleSelect({ role, label: ROLE_LABELS[role] }))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_160px]">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Allowed paths (comma separated)</span>
                <input value={paths} onChange={(e) => setPaths(e.target.value)} className="focus-ring h-10 rounded-lg border border-line-soft bg-inset/70 px-3 font-mono text-[12.5px] text-ink" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] text-muted">Timeout (minutes)</span>
                <input type="number" min={1} max={240} value={timeoutMinutes} onChange={(e) => setTimeoutMinutes(Math.max(1, Math.min(240, Number(e.target.value) || 1)))} className="focus-ring tabular h-10 rounded-lg border border-line-soft bg-inset/70 px-3 text-[13px] text-ink" />
              </label>
            </div>

            {executionMode === 'simulated' ? (
              <fieldset className="rounded-xl border border-dashed border-warning/30 p-4">
                <legend className="px-2 text-[11px] font-medium tracking-[0.08em] text-[#f6c98a] uppercase">Simulation scenario</legend>
                <div className="grid gap-2 md:grid-cols-3">
                  {SCENARIOS.map((s) => (
                    <label key={s.value} className={cx('flex cursor-pointer flex-col gap-1 rounded-lg border p-3', scenario === s.value ? 'border-warning/50 bg-warning/[0.06]' : 'border-line-soft hover:bg-white/[0.02]')}>
                      <span className="flex items-center gap-2 text-[13px] text-ink">
                        <input type="radio" name="scenario" value={s.value} checked={scenario === s.value} onChange={() => setScenario(s.value)} className="accent-[#f3b45a]" />
                        {s.label}
                      </span>
                      <span className="text-[11.5px] text-muted">{s.hint}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Preflight preview" sub={`${def.name} · v${def.version}`} />
            <ol className="flex flex-col gap-2 px-5 pb-4">
              {layers.flatMap((layer, i) =>
                layer.map((id) => {
                  const s = def.steps.find((x) => x.id === id)!;
                  return (
                    <li key={id} className="flex items-center gap-3 rounded-lg border border-line-soft bg-raised/35 px-3 py-2">
                      <span className="tabular w-4 font-mono text-[10.5px] text-faint">{i + 1}</span>
                      {s.provider ? <ProviderMark provider={s.provider} size={20} /> : <span className="h-5 w-5 rounded-md bg-white/5" />}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] text-ink">
                          {s.label} {layer.length > 1 ? <span className="text-[10.5px] text-telemetry">parallel</span> : null}
                        </span>
                        <span className="block truncate text-[10.5px] text-muted">{s.outputs.length ? s.outputs.join(', ') : s.type.replace('_', ' ')}{s.workspace === 'isolated-worktree' ? ' · own worktree' : ''}</span>
                      </span>
                      <span className={cx('rounded border px-1.5 py-px font-mono text-[10px]', SIDE_EFFECT_TONE[s.sideEffectClass])}>{s.sideEffectClass}</span>
                    </li>
                  );
                }),
              )}
            </ol>
            <div className="border-t border-line-soft px-5 py-4">
              <div className="mb-2 flex items-center gap-2 text-[12.5px] font-medium text-ink">
                <ShieldCheck size={15} className="text-success" /> Approval policy
              </div>
              <ul className="space-y-1 text-[12px] text-muted">
                {gated ? (
                  <li>
                    • {gated.type === 'git_push' ? 'Branch push' : 'Draft PR proposal'}: <span className="text-ink">approve once</span>, single-use grant bound to the exact {gated.type === 'git_push' ? 'remote, branch and commit' : 'arguments'}
                  </li>
                ) : (
                  <li>• External writes: <span className="text-ink">none</span> — read-only steps need no approval gate</li>
                )}
                <li>• Merge to default branch: <span className="text-ink">not part of this workflow</span></li>
                <li>• Production deploy: <span className="text-ink">never</span> (rejected by validation)</li>
                {executionMode === 'live' && writes ? (
                  <li>• Data access: {readScope}; writes <span className="text-ink">only under {allowedPaths.join(', ') || 'no paths'}</span>, checked by the host on the diff (symlinks rejected)</li>
                ) : executionMode === 'live' ? (
                  <li>• Data access: read-only — {readScope}; allowed-path filtering is <span className="text-ink">not enforced</span> for read-only steps yet</li>
                ) : (
                  <li>• Data access: allowed paths only — {allowedPaths.join(', ') || 'none'}</li>
                )}
              </ul>
              {issues.length ? (
                <ul className="mt-3 space-y-1 text-[12px] text-danger">
                  {issues.map((i) => (
                    <li key={i.code + i.message}>⚠ {i.message}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-[11.5px] text-success">✓ Workflow validates: no cycles, gates in place, bounded parallelism ({def.concurrency.maxParallelSteps}).</p>
              )}
            </div>
          </Card>
          {error ? (
            <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-[12.5px] text-[#ffb3bf]">
              {error.message}
              {error.blockers ? (
                <ul className="mt-2 list-disc pl-5">
                  {error.blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          <Button variant="primary" className="h-12 text-[14.5px]" disabled={!canStart} onClick={() => void submit()} title={liveBlocked ? 'Resolve the live blockers first' : !goalOk ? 'Enter a goal first' : undefined}>
            <Rocket size={17} /> {busy ? 'Starting…' : executionMode === 'simulated' ? 'Start simulated mission' : 'Start live mission'}
          </Button>
          <p className="text-center text-[11px] text-faint">{executionMode === 'simulated' ? 'Creates a durable run with a stable URL. Simulated missions contact no provider, host or repository.' : 'Creates a durable live run. The host keeps working if you close this tab; cancel from the run page.'}</p>
        </div>
      </div>
    </>
  );
}
