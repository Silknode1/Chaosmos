import type { ProviderId, RunStatus, StepStatus } from '@chaosmos/contracts';

export const PROVIDER_META: Record<ProviderId | 'core', { label: string; short: string; color: string; glyph: string }> = {
  claude: { label: 'Claude Code', short: 'Claude', color: '#a98bff', glyph: 'Cl' },
  codex: { label: 'Codex CLI', short: 'Codex', color: '#5b8cff', glyph: 'Cx' },
  gemini: { label: 'Gemini CLI', short: 'Gemini', color: '#26bce3', glyph: 'Ge' },
  grok: { label: 'Grok CLI', short: 'Grok', color: '#f07ac8', glyph: 'Gk' },
  core: { label: 'Runtime', short: 'Runtime', color: '#8fa3c7', glyph: 'Rt' },
};

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'unknown' | 'active';

/** Status semantics (DESIGN_SYSTEM): amber blocked · coral failed · gray unknown · mint succeeded. */
export function statusTone(s: RunStatus | StepStatus | string): Tone {
  switch (s) {
    case 'succeeded':
    case 'granted':
    case 'online':
      return 'success';
    case 'waiting_for_approval':
    case 'pending':
    case 'stale':
    case 'blocked':
      return 'warning';
    case 'failed':
    case 'lost':
    case 'denied':
    case 'revoked':
      return 'danger';
    case 'running':
    case 'leased':
    case 'ready':
      return 'active';
    case 'queued':
    case 'created':
      return 'info';
    case 'unknown':
    case 'disconnected':
    case 'expired':
      return 'unknown';
    default:
      return 'neutral';
  }
}

export const TONE_STYLES: Record<Tone, { text: string; bg: string; border: string; dot: string }> = {
  success: { text: 'text-[#5fe3c6]', bg: 'bg-[#2ccfaf]/10', border: 'border-[#2ccfaf]/30', dot: '#2ccfaf' },
  warning: { text: 'text-[#f6c98a]', bg: 'bg-[#f3b45a]/10', border: 'border-[#f3b45a]/35', dot: '#f3b45a' },
  danger: { text: 'text-[#ff98a8]', bg: 'bg-[#f16c81]/10', border: 'border-[#f16c81]/35', dot: '#f16c81' },
  active: { text: 'text-[#7fdcf5]', bg: 'bg-[#26bce3]/10', border: 'border-[#26bce3]/35', dot: '#26bce3' },
  info: { text: 'text-[#c4b5ff]', bg: 'bg-[#805cf5]/12', border: 'border-[#805cf5]/35', dot: '#a98bff' },
  unknown: { text: 'text-[#aab4c8]', bg: 'bg-[#8fa3c7]/10', border: 'border-[#8fa3c7]/30', dot: '#8fa3c7' },
  neutral: { text: 'text-muted', bg: 'bg-white/5', border: 'border-white/10', dot: '#5d6d89' },
};

export function statusLabel(s: string): string {
  const map: Record<string, string> = {
    waiting_for_approval: 'Needs approval',
    succeeded: 'Succeeded',
    failed: 'Failed',
    cancelled: 'Cancelled',
    running: 'Running',
    queued: 'Queued',
    created: 'Created',
    unknown: 'Unknown',
    pending: 'Needs review',
    granted: 'Approved',
    denied: 'Denied',
    expired: 'Expired',
    lost: 'Lost',
    skipped: 'Skipped',
    leased: 'Leased',
    ready: 'Ready',
    online: 'Online',
    stale: 'Stale',
    disconnected: 'Disconnected',
    revoked: 'Revoked',
    simulated: 'Simulated',
  };
  return map[s] ?? s;
}
