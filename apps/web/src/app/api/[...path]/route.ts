import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';

/**
 * Same-origin proxy to the control plane. Attaches the owner credential
 * server-side (the browser never sees it), enforces same-origin for
 * mutations (CSRF), and refuses host-daemon endpoints from browsers.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const API = process.env.CHAOSMOS_API_URL ?? 'http://127.0.0.1:4000';
let cachedToken: string | undefined;

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    const pkg = path.join(dir, 'package.json');
    if (existsSync(pkg)) {
      try {
        if (JSON.parse(readFileSync(pkg, 'utf8')).name === 'chaosmos') return dir;
      } catch {
        /* keep walking */
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

function ownerToken(): string | undefined {
  if (process.env.CHAOSMOS_OWNER_TOKEN) return process.env.CHAOSMOS_OWNER_TOKEN;
  if (cachedToken) return cachedToken;
  const file = path.join(repoRoot(), 'local-run-data', 'owner-token');
  if (existsSync(file)) cachedToken = readFileSync(file, 'utf8').trim();
  return cachedToken;
}

const BLOCKED = [/^v1\/hosts\/enroll$/, /^v1\/hosts\/[^/]+\/heartbeat$/, /^v1\/hosts\/[^/]+\/jobs(\/|$)/];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await ctx.params;
  const sub = parts.join('/');
  if (!sub.startsWith('v1/') || BLOCKED.some((re) => re.test(sub))) {
    return Response.json({ error: { code: 'forbidden', message: 'Not available to browsers' } }, { status: 403 });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // Compare against the Host the browser actually addressed (Next normalizes
    // nextUrl to "localhost", which would wrongly refuse 127.0.0.1 origins).
    const origin = req.headers.get('origin');
    const host = req.headers.get('host');
    const site = req.headers.get('sec-fetch-site');
    let originHost: string | null = null;
    try {
      originHost = origin ? new URL(origin).host : null;
    } catch {
      originHost = 'invalid';
    }
    if ((origin && originHost !== host) || (site && site !== 'same-origin')) {
      return Response.json({ error: { code: 'csrf', message: 'Cross-origin mutation refused' } }, { status: 403 });
    }
  }
  const token = ownerToken();
  if (!token) {
    return Response.json({ error: { code: 'control_plane_unconfigured', message: 'Owner token not found — start the control plane first (npm run dev:api)' } }, { status: 503 });
  }
  const headers = new Headers({ authorization: `Bearer ${token}` });
  for (const h of ['content-type', 'idempotency-key', 'last-event-id', 'accept']) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${API}/api/${sub}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.text(),
      signal: req.signal,
      cache: 'no-store',
    });
  } catch {
    return Response.json({ error: { code: 'control_plane_unreachable', message: `Control plane unreachable at ${API}` } }, { status: 502 });
  }
  const out = new Headers();
  const ct = upstream.headers.get('content-type');
  if (ct) out.set('content-type', ct);
  out.set('cache-control', 'no-store, no-transform');
  if (ct?.startsWith('text/event-stream')) out.set('x-accel-buffering', 'no');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { proxy as GET, proxy as POST };
