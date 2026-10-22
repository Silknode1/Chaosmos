import type { AdapterCapabilities, ProviderId, RunEventInput } from '@chaosmos/contracts';

/**
 * Provider adapter contract (docs/AGENT_ADAPTERS.md). Four tools ≠ one protocol:
 * every optional method is gated by the capability record produced by `probe`.
 * Authorization is enforced by Chaosmos and the host runtime regardless of any
 * vendor-side permission prompt.
 */

export interface HostContext {
  hostId: string;
  os: NodeJS.Platform | string;
  arch: string;
  /** Extra directories searched after PATH (e.g. ~/.grok/bin). */
  extraBinDirs?: string[];
  probeTimeoutMs?: number;
}

export interface AgentTask {
  runId: string;
  stepRunId: string;
  goal: string;
  /** Pinned commit the step's worktree was created from. */
  repoCommit?: string;
  acceptanceCriteria?: string[];
  allowedPaths: string[];
  /** Explicit handoff artifacts from upstream steps (never provider session state). */
  artifactIds?: string[];
}

export interface ScopedExecutionContext {
  hostId: string;
  /** Canonical worktree path already verified to sit inside the approved root. */
  workspacePath: string;
  allowedTools: string[];
  timeoutMs: number;
  /** Signed, scope-limited execution ticket issued by the scheduler. */
  executionTicket: string;
  simulated: boolean;
  correlationId?: string;
}

export interface SessionHandle {
  provider: ProviderId;
  runId: string;
  stepRunId: string;
  hostId: string;
  /** Vendor session id (e.g. Claude session_id) when one has been observed. */
  externalSessionRef?: string;
  pid?: number;
  startedAt: string;
}

/** Raw, untrusted vendor event before normalization. */
export interface ProviderEvent {
  provider: ProviderId;
  externalType: string;
  receivedAt: string;
  raw: unknown;
}

export interface ApprovalDecision {
  approvalId: string;
  decision: 'approve_once' | 'deny';
  grantId?: string;
}

export interface SavedSession {
  provider: ProviderId;
  externalSessionRef: string;
  runId: string;
  stepRunId: string;
  hostId: string;
}

export interface ArtifactManifest {
  artifacts: { name: string; kind: string; path: string; sha256: string; size: number }[];
}

export interface AgentAdapter {
  id: ProviderId;
  probe(host: HostContext): Promise<AdapterCapabilities>;
  start(input: AgentTask, ctx: ScopedExecutionContext): Promise<SessionHandle>;
  events(session: SessionHandle, afterCursor?: string): AsyncIterable<ProviderEvent>;
  sendInput?(session: SessionHandle, text: string): Promise<void>;
  answerProviderApproval?(session: SessionHandle, decision: ApprovalDecision): Promise<void>;
  interrupt?(session: SessionHandle): Promise<void>;
  resume?(record: SavedSession): Promise<SessionHandle>;
  terminate(session: SessionHandle, reason: string): Promise<void>;
  collectArtifacts(session: SessionHandle): Promise<ArtifactManifest>;
}

/** Context a stream normalizer needs to produce RunEventInput envelopes. */
export interface NormalizeContext {
  runId: string;
  stepRunId?: string;
  hostId?: string;
  sessionId?: string;
  correlationId?: string;
  simulated: boolean;
  /** Prefix for deterministic event ids: `${idPrefix}_${n}`. */
  idPrefix: string;
  /** Monotonic counter owned by the caller so ids stay deterministic across lines. */
  counter: { next: number };
  /** Clock injection for tests. */
  now?: () => string;
}

export type StreamNormalizer = (line: string, ctx: NormalizeContext) => RunEventInput[];
