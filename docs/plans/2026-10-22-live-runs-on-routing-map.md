<!-- Live plan artifact from run run_rfHl9sGfhvxK (Claude Code 2.1.306, Sonnet, effort medium, claude.ai Pro) against the local Chaosmos snapshot at 7a08f40. Untrusted model output, kept for reference; line numbers refer to that commit. -->

## Summary
`projectRouting` takes one `workflowId` (default `parallel-code-review`) and drops every run for any other workflow. `OverviewView` never passes a workflow, so live `readonly-plan` runs reach the KPIs and run lists but never the map. The plan is to group runs by workflow, project each group against its own definition, and add a workflow picker that defaults to the workflow with the most runs in scope. Each projection also records how many of its runs are simulated or live, so the map can label them.

## Relevant code
- `packages/telemetry/src/routing.ts:87-90` takes `workflowId = 'parallel-code-review'`, throws if the id is unknown, and filters with `(r.workflowId ?? workflowId) === workflowId`. A run with no `workflowId` is therefore counted as the requested workflow.
- `routing.ts:59-78` (`stepLanes`) and `routing.ts:113-145` (seeding) are already generic over a `WorkflowDefinition`. Denominators are set at `routing.ts:202` as the source node's count. `RoutingProjection` (`routing.ts:46-53`) has no simulated or live fields.
- `packages/orchestration/src/workflow.ts:65-79`: `READONLY_PLAN` has one agent step (`plan`, claude, stage `plan`). It is both root and sink, so a succeeded run produces `intake@claude → plan@claude → deliver@claude`.
- `packages/orchestration/src/reducer.ts:60-65, 169, 184` (`RunProjection`): `workflowId` is optional and comes from `payload.workflow`. `simulated` is OR-ed across events, so one simulated event marks the whole run simulated.
- `apps/web/src/components/overview/OverviewView.tsx:127-129` builds `projectRouting(scopeRuns)` with no workflow. Line 184 hard-codes "parallel-code-review · N runs". Line 275 shows the sim badge from `computeKpis`. Lines 138-141 compute lane totals from the projection.
- `apps/web/src/components/overview/RoutingMap.tsx:15, 20, 238-239, 374-384`: stage x-positions and labels are fixed. The sink is labelled "Propose PR" and described as "approved draft PR proposal recorded". `deliverActive` keys on `stepKey === 'propose_pr'`.
- `packages/telemetry/src/telemetry.test.ts:16-46` has the existing projection tests.
- `panels.tsx:498` already renders `SimBadge` or `LiveBadge` per run.

## Changes
**`packages/telemetry/src/routing.ts`**
- Add `projectRoutingByWorkflow(runs)`. It groups runs by `workflowId`, projects each group with the existing generic code, and returns `{ projections, unmapped }`.
- Stop defaulting a missing `workflowId` to the requested workflow. Count those runs, and runs with an unknown id, in `unmapped` so the UI can say "N runs not shown". Today they are silently folded into `parallel-code-review` (`routing.ts:90`), which inflates counts.
- Replace the throw at line 89 with this handling so one unknown workflow can't crash the Overview page.
- Add `simulatedRuns` and `liveRuns` to `RoutingProjection`, counted from `run.simulated` over the scoped runs.
- Give the deliver node a label derived from the sink step's type instead of the fixed "Delivered". For a sink that is not `git_pull_request`, use "Completed".

**`RoutingMap.tsx`**
- Derive the stage columns, `STAGE_LABEL` and the sink text from the projection. Do not use the fixed maps for non-PR workflows.
- Reword the sink's aria-label and `<title>` (lines 374-378) so a plan-only run is never described as an approved PR.
- Compute `deliverActive` from sink-step nodes instead of the `propose_pr` key.

**`OverviewView.tsx`**
- Use the grouped projections. Add a `Segmented` workflow selector, defaulting to the workflow with the most runs in scope.
- Replace the hard-coded subtitle at line 184 with the selected workflow id, run count, and "N simulated · M live".
- Show an "N runs not mapped" note when `unmapped` is non-empty.
- Keep `computeKpis` on all runs. The KPIs and the map then differ by design, and the subtitle states which scope each covers.

**`panels.tsx`**: check `VerticalDag` (line 394) for the same hard-coded stages.

## Steps
1. Add the `simulatedRuns`/`liveRuns` fields and `projectRoutingByWorkflow` in `routing.ts`, and remove the throw and the default-workflow fallback.
2. Write the telemetry tests first (below).
3. Make the map and `VerticalDag` stage and sink labels data-driven.
4. Add the selector, the new subtitle and the unmapped note in `OverviewView`.
5. Run the checks.

## Verification
Commands from `package.json` and `CLAUDE.md`:
- `npm run typecheck`
- `npm test`
- `npm run check` (typecheck plus tests)
- `npm run e2e` (Playwright), which must never click "Start live mission".
- `CLAUDE.md` says to prefix npm with `env -u NODE_ENV` if the shell exports `NODE_ENV=production`.

New tests in `telemetry.test.ts`:
- A `readonly-plan` run (using `reduceEvents`) produces the lane `claude`, `intake@claude→plan@claude` with count 1, and a denominator of 1.
- A mixed set of runs yields separate projections with no cross-counting.
- A run with a missing or unknown workflow lands in `unmapped`.
- The simulated/live counts are correct, and a run with any simulated event is counted as simulated.
- A failed or running `readonly-plan` run is counted in `exception` or `active` and not as delivered.
- The `formatShare` thresholds still hold.

## Risks and open questions
- **Mixed simulated and live runs on one ribbon:** `ribbon width = run count` combines both. The owner should decide whether to (a) keep the combined count with the sim/live split in the subtitle, or (b) add a simulated/live/all filter. I recommend (a) now, with the split also shown in the inspector.
- **Replay mode:** `useReplay` builds runs with `emptyRun`, and `workflowId` is set only from a `run.created` event's `payload.workflow` (`reducer.ts:184`). Windowed replay that starts mid-run could leave `workflowId` unset and push those runs into `unmapped`. I could not confirm from the files I read whether `run.created` always carries `payload.workflow`.
- **Workflow selector default:** the choice between "most runs" and "most recent" is an owner decision.
- **Single-step map:** one-step workflows leave most columns empty. I didn't read the rest of `RoutingMap.tsx`, so layout and overflow need a visual check with `scripts/screenshot.mjs`, as `CLAUDE.md` requires.
- **Role rebinding:** live runs carry their own provider in `run.steps[id].provider` (`routing.ts:149`). Lanes therefore come from the run, not the definition, and this should stay that way.
