import { JobClaimResponseSchema, type JobArtifactInput, type JobClaimResponse, type JobFinishInput, type RunEventInput } from '@chaosmos/contracts';

/** HTTP client for the host side of live dispatch. Every call carries the host credential; job calls add the lease. */
export class JobsClient {
  constructor(
    private readonly apiUrl: string,
    private readonly hostId: string,
    private readonly credential: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async claim(): Promise<JobClaimResponse> {
    return JobClaimResponseSchema.parse(await this.call('jobs/claim', undefined, {}));
  }

  postEvents(jobId: string, lease: string, events: RunEventInput[]): Promise<unknown> {
    return this.call(`jobs/${encodeURIComponent(jobId)}/events`, lease, { events });
  }

  postArtifact(jobId: string, lease: string, artifact: JobArtifactInput): Promise<unknown> {
    return this.call(`jobs/${encodeURIComponent(jobId)}/artifacts`, lease, artifact);
  }

  /** Ask the control plane to verify and burn the push grant for exactly this operation. */
  consumeGrant(jobId: string, lease: string, descriptor: unknown): Promise<unknown> {
    return this.call(`jobs/${encodeURIComponent(jobId)}/grant`, lease, { descriptor });
  }

  finish(jobId: string, lease: string, input: JobFinishInput): Promise<unknown> {
    return this.call(`jobs/${encodeURIComponent(jobId)}/finish`, lease, input);
  }

  private async call(route: string, lease: string | undefined, body: unknown): Promise<unknown> {
    const headers: Record<string, string> = { 'content-type': 'application/json', authorization: `Bearer ${this.credential}` };
    if (lease) headers['x-chaosmos-lease'] = lease;
    const res = await this.fetchImpl(`${this.apiUrl}/api/v1/hosts/${encodeURIComponent(this.hostId)}/${route}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    if (!res.ok) throw new JobsApiError(res.status, json.error?.code ?? 'http_error', json.error?.message ?? res.statusText);
    return json;
  }
}

export class JobsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`HTTP ${status} ${code}: ${message}`);
  }
  /** The control plane no longer recognizes this lease — stop work, do not retry. */
  get leaseLost(): boolean {
    return this.status === 401 || this.status === 403;
  }
  get retryable(): boolean {
    return this.status >= 500 || this.status === 0;
  }
}
