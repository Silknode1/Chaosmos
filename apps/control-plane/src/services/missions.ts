import { eq } from 'drizzle-orm';
import { MissionInputSchema, type MissionInput, type Run } from '@chaosmos/contracts';
import { projects, runs, type Db } from '@chaosmos/db';
import { bindRoles, BUILTIN_WORKFLOWS, emptyRun, validateWorkflow } from '@chaosmos/orchestration';
import { AppError, newId } from '../util';
import { audit } from './audit';
import type { JobService } from './jobs';
import { ingestEventsTx, type DbOrTx, type IngestOptions } from './ingest';
import { rowToRun } from './mappers';

export interface MissionDeps {
  db: Db;
  ingestOpts: IngestOptions;
  onCommitted: () => void;
  realExecutionEnabled: boolean;
  jobs: JobService;
}

/** Control-plane-wide reasons live missions cannot start (the composer asks /missions/preflight for specifics). */
export function liveExecutionBlockers(realExecutionEnabled: boolean): string[] {
  return realExecutionEnabled ? [] : ['ENABLE_REAL_EXECUTION is false on the control plane.'];
}

export async function createRunRecord(
  t: DbOrTx,
  input: MissionInput,
  opts: { runId?: string; createdAt?: Date; ingestOpts: IngestOptions; principal: string; hostId?: string },
): Promise<string> {
  const base = BUILTIN_WORKFLOWS[input.workflowId];
  if (!base) throw new AppError('unknown_workflow', `Workflow ${input.workflowId} is not published`, 422);
  const def = bindRoles(base, input.roles);
  const issues = validateWorkflow(def);
  if (issues.length) throw new AppError('invalid_workflow', 'Workflow failed validation', 422, issues);
  const [project] = await t.select().from(projects).where(eq(projects.id, input.projectId)).limit(1);
  if (!project) throw new AppError('unknown_project', `Project ${input.projectId} not found`, 422);

  const runId = opts.runId ?? newId('run');
  const createdAt = (opts.createdAt ?? new Date()).toISOString();
  const simulated = input.executionMode === 'simulated';
  await t.insert(runs).values({
    id: runId,
    workflowId: def.id,
    workflowVersion: def.version,
    projectId: project.id,
    goal: input.goal,
    status: 'created',
    mode: input.executionMode,
    simulated,
    correlationId: `corr_${runId}`,
    hostId: opts.hostId ?? null,
    config: { roles: input.roles, scenario: simulated ? input.scenario : undefined, runMode: input.runMode, hostPreference: input.hostPreference, timeoutMinutes: input.timeoutMinutes, allowedPaths: input.allowedPaths, requestedBy: opts.principal },
    projection: emptyRun(runId),
    lastSequence: 0,
    createdAt,
  });
  await ingestEventsTx(
    t,
    [
      {
        id: `evt_${runId}_created`,
        runId,
        type: 'run.created',
        occurredAt: createdAt,
        source: simulated ? 'demo' : 'scheduler',
        correlationId: `corr_${runId}`,
        simulated,
        payload: { goal: input.goal, workflow: def.id, roles: input.roles, scenario: simulated ? input.scenario : undefined, requestedBy: opts.principal },
      },
    ],
    opts.ingestOpts,
  );
  return runId;
}

export async function createMission(deps: MissionDeps, raw: unknown, principal: string): Promise<Run> {
  const parsed = MissionInputSchema.safeParse(raw);
  if (!parsed.success) throw new AppError('invalid_mission', 'Mission input is invalid', 422, parsed.error.issues);
  const input = parsed.data;
  if (input.executionMode === 'simulated' && input.workflowId !== 'parallel-code-review') {
    throw new AppError('invalid_mission', 'The simulator only scripts the parallel-code-review workflow', 422);
  }
  if (input.executionMode === 'live') {
    const pre = await deps.jobs.preflight(input);
    if (pre.blockers.length || !pre.hostId) {
      await audit(deps.db, { principal, action: 'mission.create', target: 'live', outcome: 'denied', detail: { blockers: pre.blockers } });
      throw new AppError('real_execution_unavailable', 'Live execution is not available for this mission', 409, { blockers: pre.blockers });
    }
    const hostId = pre.hostId;
    const runId = await deps.db.transaction(async (t) => {
      const id = await createRunRecord(t, input, { ingestOpts: deps.ingestOpts, principal, hostId });
      await ingestEventsTx(t, [{ id: `evt_${id}_queued`, runId: id, type: 'run.queued', occurredAt: new Date().toISOString(), source: 'scheduler', correlationId: `corr_${id}`, simulated: false, hostId, payload: { host: hostId, authMethod: pre.authMethod } }], deps.ingestOpts);
      await deps.jobs.enqueueReady(t, id, hostId);
      await audit(t, { principal, action: 'mission.create', target: id, outcome: 'allowed', detail: { mode: 'live', hostId, workflow: input.workflowId, authMethod: pre.authMethod } });
      return id;
    });
    deps.onCommitted();
    const [row] = await deps.db.select().from(runs).where(eq(runs.id, runId)).limit(1);
    return rowToRun(row!);
  }
  const runId = await deps.db.transaction(async (t) => {
    const id = await createRunRecord(t, input, { ingestOpts: deps.ingestOpts, principal });
    await audit(t, { principal, action: 'mission.create', target: id, outcome: 'allowed', detail: { mode: input.executionMode, scenario: input.scenario } });
    return id;
  });
  deps.onCommitted();
  const [row] = await deps.db.select().from(runs).where(eq(runs.id, runId)).limit(1);
  return rowToRun(row!);
}
