# Design system / visual matching contract

## Source and intended fidelity

Use `../references/aetherops-ui-reference.png` as the canonical **mood + hierarchy** reference. Preserve layout logic, not fictitious business metrics or brand names. In the prototype, AetherOps is the product, not the pictured AetherOps app's assumed backend. Target viewport 1440×1024 and test 1280×800, 1024×768, 390×844.

## Tokens

See `config/design-tokens.json` (machine-readable). Suggested roles:

- `background #0B1020`; `surface #111A2C`; `surfaceRaised #17233A`; `terminal #080E19`.
- `primary #805CF5`; `lavender #B16BFF`; `telemetry #26BCE3`; `success #2CCFAF`; `warning #F3B45A`; `danger #F16C81`.
- `textPrimary #EDF2FC`; `textSecondary #93A4BE`; `border #293652`.
- Typeface: Geist/Inter (UI), JetBrains Mono (code); tabular numerals for all metrics; minimum regular body size 14px.
- Sidebar 228px desktop; topbar 64px; content gutter 24px desktop, 16px tablet, 12px mobile. Grid: 8px base; radius 12px cards and 16px graph.

## Overview layout at desktop

```
┌────────── 228px sidebar ───────┬──────────────────────────────────────────────────────────┐
│ logo / search / primary links  │ topbar: Overview    global search     alerts / profile │
│ Overview                       ├───────────┬───────────┬───────────┬────────────────────┤
│ Missions ...                   │ Active    │ Healthy   │ Approvals │ Estimated spend    │
│ Fleet ...                      ├───────────────────────────────┬──────────────────────────┤
│ status bottom                  │ Workflow routing map          │ Approval queue           │
│                                │ (large glowing Sankey)        ├──────────────────────────┤
│                                │                               │ Cost pulse (conditional) │
│                                ├──────────────┬────────────────┼──────────────────────────┤
│                                │ Agent Health │ Recent Activity │ Incident / alert summary │
└────────────────────────────────┴──────────────┴────────────────┴──────────────────────────┘
```

Hero hierarchy: title/context → KPI strip → **live workflow map** → urgent approvals → lower health/history. Prefer no gratuitous boxed card nesting. The map occupies roughly 60–65% of the main content width at desktop.

## Routing visualization semantics

1. **Read-only operations map**: custom SVG path curves or D3 Sankey. Width = **actual throughput count** over selected scope/window; branch labels show denominator. Do not show misleading percent when only a single job exists.
2. **Event pulses**: animate once on `step.started`, `handoff.created`, `step.completed`, `approval.requested`, `step.failed` events. Idling paths are low-glow static. Do not run fake continuous pulses in live mode.
3. **Click-through**: every node opens Run/Step drawer, with precise status, provenance, timestamp, worker, session link and artifacts.
4. **Error language**: amber `blocked`, coral `failed`, gray `disconnected/unknown`, mint `succeeded`; shape/text/icons reinforce color.
5. **Replay**: time slider rewinds derived state; no inference from the final screenshot.
6. **Motion**: 450–800 ms event response; `prefers-reduced-motion` swaps animation for border change + event marker.

## Component inventory

`AppShell`, `Sidebar`, `Topbar`, `GlobalSearch`, `MetricCard`, `RoutingMap`, `RunStatusChip`, `ProviderIcon`, `AgentHealthList`, `ApprovalList`, `CostPulseChart`, `EventTimeline`, `HostPill`, `GhosttyTerminalPanel`, `DiffInspector`, `ArtifactManifest`, `NotificationRail`, `EmptyState`, `ApprovalDetailDrawer`, `MissionComposer`, `WorkflowMiniDAG`, `EventModeSwitch`, `LiveReplayControl`.

All cards and lists have: skeleton, empty, error and disconnected variants. Focus rings and 44px touch targets on mobile. Keep density adjustable for control-room vs developer workspace.

## Responsive behavior

- **1440+ px**: fixed left nav, two-column hero map/approvals, lower three-column health, activity, alerts.
- **1024–1439 px**: collapsible sidebar, map + approvals two-column, cost pulse on lower row.
- **768–1023 px**: sidebar becomes drawer, map full width, approvals underneath, KPI 2×2.
- **<768 px**: bottom nav `Live · Runs · Approvals · Fleet`; vertical mini-DAG rather than horizontal Sankey; no giant code panes. Terminal read-only by default, with explicit unlock.

## Acceptance screenshots

Capture: desktop at 1440×1024; medium 1024×768; phone at 390×844; empty disconnected; active 2-agent simulated flow; failed tool/approval; reduced motion and keyboard focus state. Compare layout proportions, typography readability and card density to source. Prefer clear literal UI strings over 'AI magic' marketing copy.
