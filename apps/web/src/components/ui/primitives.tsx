'use client';

import Link from 'next/link';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { ProviderId } from '@chaosmos/contracts';
import { PROVIDER_META, statusLabel, statusTone, TONE_STYLES, type Tone } from '@/lib/providers';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function Card({ className, children, ...rest }: ComponentProps<'section'>) {
  return (
    <section className={cx('card', className)} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({ title, icon, right, sub, id }: { title: ReactNode; icon?: ReactNode; right?: ReactNode; sub?: ReactNode; id?: string }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
      <div className="min-w-0">
        <h2 id={id} className="flex items-center gap-2 font-[family-name:var(--font-display)] text-[15px] font-medium tracking-[-0.01em] text-ink">
          {icon}
          {title}
        </h2>
        {sub ? <p className="mt-0.5 text-xs text-muted">{sub}</p> : null}
      </div>
      {right ? <div className="flex shrink-0 items-center gap-2">{right}</div> : null}
    </header>
  );
}

export function StatusChip({ status, tone, label, className, size = 'sm' }: { status?: string; tone?: Tone; label?: string; className?: string; size?: 'xs' | 'sm' }) {
  const t = tone ?? statusTone(status ?? '');
  const s = TONE_STYLES[t];
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium whitespace-nowrap',
        size === 'xs' ? 'px-1.5 py-px text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
        s.text,
        s.bg,
        s.border,
        className,
      )}
    >
      <span aria-hidden className={cx('inline-block rounded-full', t === 'unknown' ? 'h-1.5 w-1.5 border border-current bg-transparent' : 'h-1.5 w-1.5')} style={t === 'unknown' ? undefined : { background: s.dot }} />
      {label ?? statusLabel(status ?? '')}
    </span>
  );
}

export function SimBadge({ className, children = 'Simulated', title }: { className?: string; children?: ReactNode; title?: string }) {
  return (
    <span
      title={title ?? 'Produced by the demo simulation engine — no provider, host or repository was contacted.'}
      className={cx('sim-badge inline-flex items-center rounded-[5px] px-1.5 py-px font-mono text-[9.5px] font-semibold tracking-[0.12em] uppercase', className)}
    >
      {children}
    </span>
  );
}

/** Counterpart to SimBadge: the item came from a real host runtime and provider CLI. */
export function LiveBadge({ className, children = 'Live', title }: { className?: string; children?: ReactNode; title?: string }) {
  return (
    <span
      title={title ?? 'Executed on a real host: events came from the host runtime and the provider CLI.'}
      className={cx('live-badge inline-flex items-center gap-1 rounded-[5px] px-1.5 py-px font-mono text-[9.5px] font-semibold tracking-[0.12em] uppercase', className)}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function ProviderMark({ provider, size = 22, className }: { provider: ProviderId | 'core' | undefined; size?: number; className?: string }) {
  const meta = PROVIDER_META[provider ?? 'core'];
  return (
    <span
      title={meta.label}
      aria-label={meta.label}
      className={cx('inline-grid shrink-0 place-items-center rounded-[7px] font-mono font-semibold', className)}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(9, size * 0.4),
        color: meta.color,
        background: `color-mix(in oklab, ${meta.color} 14%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${meta.color} 40%, transparent)`,
      }}
    >
      {meta.glyph}
    </span>
  );
}

export function IconTile({ children, color = '#805cf5', size = 44 }: { children: ReactNode; color?: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="relative inline-grid shrink-0 place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        color,
        background: `radial-gradient(circle at 50% 35%, color-mix(in oklab, ${color} 30%, transparent), color-mix(in oklab, ${color} 8%, transparent) 70%)`,
        boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 45%, transparent), 0 0 24px -6px color-mix(in oklab, ${color} 70%, transparent)`,
      }}
    >
      {children}
    </span>
  );
}

export function Button({
  variant = 'ghost',
  size = 'md',
  className,
  href,
  children,
  ...rest
}: ComponentProps<'button'> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger' | 'success'; size?: 'sm' | 'md'; href?: string }) {
  const cls = cx(
    'focus-ring inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-medium transition-[filter,background,border-color,opacity] disabled:cursor-not-allowed disabled:opacity-45',
    size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-10 px-4 text-[13.5px]',
    variant === 'primary' && 'btn-primary text-white hover:brightness-110',
    variant === 'ghost' && 'text-muted hover:bg-white/[0.05] hover:text-ink',
    variant === 'outline' && 'border border-line bg-white/[0.02] text-ink hover:border-primary/50 hover:bg-white/[0.04]',
    variant === 'danger' && 'border border-danger/40 bg-danger/10 text-[#ffb0bc] hover:bg-danger/18',
    variant === 'success' && 'border border-success/40 bg-success/12 text-[#7bf0d5] hover:bg-success/20',
    className,
  );
  if (href)
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  return (
    <button className={cls} {...rest}>
      {children}
    </button>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon ? <div className="mb-1 text-faint">{icon}</div> : null}
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="max-w-sm text-xs leading-relaxed text-muted">{body}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Sparkline({ values, color = '#2ccfaf', width = 84, height = 26, label }: { values: number[]; color?: string; width?: number; height?: number; label?: string }) {
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((v, i) => [i * step, height - 3 - (v / max) * (height - 6)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const id = `spark-${color.replace('#', '')}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? `Trend: ${values.join(', ')}`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Accessible slide-over used for drill-down inspectors. */
export function Drawer({ open, onClose, title, children, width = 460 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <button aria-label="Close panel" className="absolute inset-0 bg-[#03060f]/60 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Details'}
        tabIndex={-1}
        className="drawer-in relative flex h-full w-full flex-col border-l border-line bg-surface/95 shadow-2xl outline-none"
        style={{ maxWidth: width }}
      >
        <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
          <div className="min-w-0 text-[15px] font-medium text-ink">{title}</div>
          <button onClick={onClose} className="focus-ring rounded-md p-1.5 text-muted hover:bg-white/5 hover:text-ink" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function KeyValue({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-[12.5px]">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label, size = 'sm' }: { value: T; options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md' }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[9px] border border-line-soft bg-inset/70 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'focus-ring rounded-[7px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
            size === 'sm' ? 'px-2.5 py-1 text-[12px]' : 'px-3.5 py-1.5 text-[13px]',
            value === o.value ? 'bg-raised text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]' : 'text-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, sub, right, eyebrow }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <div className="mb-1.5">{eyebrow}</div> : null}
        <h1 className="font-[family-name:var(--font-display)] text-[26px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-[30px]">{title}</h1>
        {sub ? <p className="mt-1.5 max-w-2xl text-[13.5px] text-muted">{sub}</p> : null}
      </div>
      {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
    </div>
  );
}
