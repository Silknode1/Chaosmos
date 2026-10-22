'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  History,
  LayoutDashboard,
  ListTree,
  Menu,
  Rocket,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Workflow,
  X,
} from 'lucide-react';
import { DIRECTIONS, useDirection } from '@/lib/direction';
import { relTime } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import { cx, SimBadge } from '@/components/ui/primitives';
import { useAlerts } from '@/components/overview/alerts';

const NAV = [
  { href: '/overview', label: 'Overview', icon: LayoutDashboard },
  { href: '/missions/new', label: 'Missions', icon: Rocket },
  { href: '/runs', label: 'Runs', icon: ListTree },
  { href: '/workflows', label: 'Workflow Studio', icon: Workflow },
  { href: '/fleet', label: 'Fleet', icon: Server },
  { href: '/approvals', label: 'Approvals', icon: ShieldCheck, badge: 'approvals' as const },
  { href: '/analytics', label: 'Analytics', icon: BarChart3 },
  { href: '/history', label: 'History', icon: History },
  { href: '/settings', label: 'Settings', icon: Settings },
];

const MOBILE_NAV = [
  { href: '/overview', label: 'Live', icon: Activity },
  { href: '/runs', label: 'Runs', icon: ListTree },
  { href: '/approvals', label: 'Approvals', icon: ShieldCheck, badge: 'approvals' as const },
  { href: '/fleet', label: 'Fleet', icon: Server },
];

export function ChaosmosMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <linearGradient id="cm-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c9b6ff" />
          <stop offset=".5" stopColor="#805cf5" />
          <stop offset="1" stopColor="#26bce3" />
        </linearGradient>
        <linearGradient id="cm-b" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5b8cff" stopOpacity=".9" />
          <stop offset="1" stopColor="#4a2fd0" stopOpacity=".9" />
        </linearGradient>
        <filter id="cm-g" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <path d="M20 3 L34 12 L34 28 L20 37 L6 28 L6 12 Z" fill="url(#cm-a)" opacity=".45" filter="url(#cm-g)" />
      <path d="M20 4 L33.5 12.3 L33.5 27.7 L20 36 L6.5 27.7 L6.5 12.3 Z" fill="url(#cm-b)" />
      <path d="M20 4 L33.5 12.3 L20 20 Z" fill="#d9ccff" opacity=".55" />
      <path d="M6.5 12.3 L20 20 L6.5 27.7 Z" fill="#26bce3" opacity=".35" />
      <path d="M20 20 L33.5 27.7 L20 36 Z" fill="#1b1060" opacity=".45" />
      <ellipse cx="20" cy="20" rx="17.5" ry="6.2" fill="none" stroke="url(#cm-a)" strokeWidth="1.1" opacity=".8" transform="rotate(-24 20 20)" />
      <circle cx="35.2" cy="13.4" r="1.6" fill="#e8deff" />
    </svg>
  );
}

function useApprovalCount() {
  return useLive().approvals.length;
}

function ConnectionPill() {
  const { connection, lastEventAt, meta } = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const map = {
    live: { label: 'Live', color: '#2ccfaf' },
    loading: { label: 'Connecting', color: '#93a4be' },
    reconnecting: { label: 'Reconnecting', color: '#f3b45a' },
    error: { label: 'Control plane offline', color: '#f16c81' },
  } as const;
  const m = map[connection];
  return (
    <span
      className="hidden items-center gap-2 rounded-full border border-line-soft bg-inset/60 px-3 py-1 text-xs text-muted md:inline-flex"
      title={`Event stream ${m.label.toLowerCase()} · last event ${lastEventAt ? relTime(new Date(lastEventAt).toISOString()) : 'none this session'} · db ${meta?.database ?? '?'}`}
    >
      <span className="relative inline-flex h-2 w-2">
        {connection === 'live' ? <span className="absolute inset-0 animate-ping rounded-full opacity-40 motion-reduce:hidden" style={{ background: m.color }} /> : null}
        <span className="relative inline-block h-2 w-2 rounded-full" style={{ background: m.color }} />
      </span>
      <span className="text-ink">{m.label}</span>
    </span>
  );
}

function NotificationBell() {
  const alerts = useAlerts();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const urgent = alerts.filter((a) => a.severity !== 'info').length;
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Notifications: ${urgent} need attention`}
        className="focus-ring relative grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-ink"
      >
        <Bell size={17} />
        {urgent > 0 ? <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-warning shadow-[0_0_8px_#f3b45a]" /> : null}
      </button>
      {open ? (
        <div className="card drawer-in absolute right-0 z-50 mt-2 w-[340px] overflow-hidden" role="menu">
          <div className="border-b border-line-soft px-4 py-3 text-[13px] font-medium">Needs attention</div>
          <ul className="scrollbar-thin max-h-[360px] overflow-y-auto">
            {alerts.length === 0 ? <li className="px-4 py-6 text-center text-xs text-muted">Nothing is blocked. Disconnected hosts and pending approvals appear here.</li> : null}
            {alerts.slice(0, 8).map((a) => (
              <li key={a.id}>
                <Link href={a.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 text-[12.5px] hover:bg-white/[0.04]" role="menuitem">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: a.color }} />
                  <span className="min-w-0">
                    <span className="block text-ink">{a.title}</span>
                    <span className="block truncate text-muted">{a.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  href: string;
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { runs, approvals } = useLive();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);
  const items = useMemo<PaletteItem[]>(() => {
    const pages = NAV.map((n) => ({ id: n.href, label: n.label, hint: 'Page', href: n.href }));
    const runItems = Object.values(runs)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      .map((r) => ({ id: r.runId, label: r.goal || r.runId, hint: `Run · ${r.status.replace(/_/g, ' ')} · ${r.runId}`, href: `/runs/${r.runId}` }));
    const apr = approvals.map((a) => ({ id: a.id, label: `Approve: ${a.operation.replace(/_/g, ' ')}`, hint: `Approval · ${a.runId}`, href: `/approvals?id=${a.id}` }));
    const all = [...pages, ...apr, ...runItems];
    const needle = q.trim().toLowerCase();
    return (needle ? all.filter((i) => `${i.label} ${i.hint}`.toLowerCase().includes(needle)) : all).slice(0, 12);
  }, [runs, approvals, q]);
  if (!open) return null;
  const go = (i: PaletteItem | undefined) => {
    if (!i) return;
    onClose();
    router.push(i.href);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="presentation">
      <button aria-label="Close search" className="absolute inset-0 bg-[#03060f]/70 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Search" className="card drawer-in relative w-full max-w-xl overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line-soft px-4">
          <Search size={16} className="text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter') go(items[idx]);
            }}
            placeholder="Search runs, approvals, pages…"
            aria-label="Search runs, approvals and pages"
            className="h-12 flex-1 bg-transparent text-[14px] text-ink placeholder:text-faint focus:outline-none"
          />
          <kbd className="rounded border border-line px-1.5 font-mono text-[10px] text-muted">esc</kbd>
        </div>
        <ul className="scrollbar-thin max-h-[50vh] overflow-y-auto py-1" role="listbox">
          {items.length === 0 ? <li className="px-4 py-6 text-center text-xs text-muted">No matches</li> : null}
          {items.map((i, n) => (
            <li key={i.id} role="option" aria-selected={n === idx}>
              <button onMouseEnter={() => setIdx(n)} onClick={() => go(i)} className={cx('flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left', n === idx && 'bg-white/[0.05]')}>
                <span className="truncate text-[13px] text-ink">{i.label}</span>
                <span className="shrink-0 truncate font-mono text-[10.5px] text-muted">{i.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const approvals = useApprovalCount();
  const { connection, hosts, meta } = useLive();
  const { direction, setDirection } = useDirection();
  const online = hosts.filter((h) => h.status === 'online').length;
  const simulated = hosts.filter((h) => h.simulated).length;
  const offline = hosts.filter((h) => h.status === 'disconnected' || h.status === 'stale').length;
  return (
    <div className="flex h-full flex-col">
      <Link href="/overview" onClick={onNavigate} className="focus-ring flex items-center gap-2.5 px-5 pt-5 pb-6">
        <ChaosmosMark />
        <span className="font-[family-name:var(--font-display)] text-[19px] font-semibold tracking-[-0.02em] text-ink">Chaosmos</span>
      </Link>
      <nav aria-label="Primary" className="flex flex-col gap-0.5 px-3">
        {NAV.map((n) => {
          const active = pathname === n.href || (n.href !== '/overview' && pathname.startsWith(n.href.split('/').slice(0, 2).join('/')));
          const Icon = n.icon;
          return (
            <Link
              key={n.href}
              href={n.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'focus-ring group relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[13.5px] transition-colors',
                active ? 'bg-gradient-to-r from-primary/22 to-primary/5 text-ink shadow-[inset_0_0_0_1px_rgb(128_92_245/0.28)]' : 'text-muted hover:bg-white/[0.04] hover:text-ink',
              )}
            >
              {active ? <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-lavender shadow-[0_0_10px_#b16bff]" /> : null}
              <Icon size={17} strokeWidth={1.75} className={active ? 'text-lavender' : 'text-faint group-hover:text-muted'} />
              <span className="flex-1">{n.label}</span>
              {n.badge === 'approvals' && approvals > 0 ? (
                <span className="tabular rounded-full bg-warning/15 px-1.5 text-[11px] font-semibold text-warning">{approvals}</span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-3 p-3">
        <div className="card px-4 py-3.5">
          <div className="flex items-center justify-between text-[12.5px] font-medium text-ink">
            Platform status
            <span className={cx('h-2 w-2 rounded-full', connection === 'live' ? 'bg-success shadow-[0_0_8px_#2ccfaf]' : connection === 'error' ? 'bg-danger' : 'bg-warning')} />
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            {connection === 'live' ? 'Control plane connected' : connection === 'error' ? 'Control plane unreachable' : 'Connecting to control plane…'}
            <br />
            Hosts: <span className="text-ink">{online} online</span>
            {offline ? <span className="text-warning"> · {offline} offline</span> : null} · {simulated} simulated
          </p>
          {meta?.demoMode ? (
            <div className="mt-2.5 flex items-center gap-2">
              <SimBadge>Demo mode</SimBadge>
              <span className="text-[10.5px] text-faint">{meta.realExecutionEnabled ? 'live exec on' : 'live exec off'}</span>
            </div>
          ) : null}
          <Link href="/fleet" onClick={onNavigate} className="mt-2 inline-block text-[11.5px] font-medium text-telemetry hover:underline">
            View fleet →
          </Link>
        </div>
        <div className="card px-3 py-3">
          <label htmlFor="direction-select" className="px-1 text-[10.5px] font-medium tracking-[0.1em] text-faint uppercase">
            Visual direction
          </label>
          <div className="relative mt-1.5">
            <select
              id="direction-select"
              value={direction}
              onChange={(e) => setDirection(e.target.value as typeof direction)}
              className="focus-ring h-9 w-full appearance-none rounded-lg border border-line-soft bg-inset/70 pr-8 pl-3 text-[12.5px] text-ink"
            >
              {DIRECTIONS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-2.5 right-2.5 text-muted" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const approvals = useApprovalCount();
  const pathname = usePathname();
  const { meta } = useLive();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="relative min-h-dvh">
      <div className="app-atmosphere" aria-hidden />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded focus:bg-raised focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop sidebar ≥1024px */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[228px] border-r border-line-soft bg-[color-mix(in_oklab,var(--color-bg)_82%,transparent)] backdrop-blur-xl lg:block">
        <SidebarContent />
      </aside>

      {/* Tablet drawer 768–1023px */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button aria-label="Close navigation" className="absolute inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <aside className="drawer-in absolute inset-y-0 left-0 w-[260px] border-r border-line bg-bg">
            <button aria-label="Close navigation" onClick={() => setDrawerOpen(false)} className="focus-ring absolute top-5 right-3 rounded p-1 text-muted">
              <X size={16} />
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="relative z-10 lg:pl-[228px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line-soft/70 bg-[color-mix(in_oklab,var(--color-bg)_70%,transparent)] px-3 backdrop-blur-xl sm:px-4 md:px-6">
          <button aria-label="Open navigation" onClick={() => setDrawerOpen(true)} className="focus-ring hidden rounded-md p-2 text-muted hover:text-ink md:block lg:hidden">
            <Menu size={18} />
          </button>
          <Link href="/overview" className="flex items-center gap-2 md:hidden" aria-label="Chaosmos home">
            <ChaosmosMark size={26} />
          </Link>
          <button
            onClick={() => setPaletteOpen(true)}
            className="focus-ring flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border border-line-soft bg-inset/55 px-3 text-left text-[13px] text-faint transition-colors hover:border-line md:max-w-[440px]"
            aria-label="Search runs, approvals and pages"
          >
            <Search size={15} className="shrink-0" />
            <span className="truncate">Search runs, agents, approvals…</span>
            <kbd className="ml-auto hidden rounded border border-line px-1.5 py-px font-mono text-[10px] text-muted sm:inline">⌘K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {meta?.demoMode ? <SimBadge className="hidden xl:inline-flex" title="Every run, cost and event shown is produced by the simulation engine unless marked live.">Demo · simulated data</SimBadge> : null}
            <ConnectionPill />
            <NotificationBell />
            <div className="hidden items-center gap-2.5 border-l border-line-soft pl-3 sm:flex">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-primary/60 to-telemetry/50 text-[12px] font-semibold text-white ring-1 ring-white/15">O</span>
              <span className="hidden leading-tight md:block">
                <span className="block text-[12.5px] text-ink">Owner</span>
                <span className="block text-[11px] text-muted">Local · single-owner</span>
              </span>
            </div>
          </div>
        </header>

        <main id="main" className="relative mx-auto max-w-[1600px] px-3 pt-5 pb-28 sm:px-4 md:px-6 md:pt-6 md:pb-10" key={pathname}>
          {children}
        </main>
      </div>

      {/* Mobile bottom nav <768px: Live · Runs · Approvals · Fleet */}
      <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-[color-mix(in_oklab,var(--color-bg)_88%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        {MOBILE_NAV.map((n) => {
          const active = pathname.startsWith(n.href);
          const Icon = n.icon;
          return (
            <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined} className={cx('relative flex h-16 flex-col items-center justify-center gap-1 text-[11px]', active ? 'text-ink' : 'text-muted')}>
              <Icon size={19} strokeWidth={1.75} className={active ? 'text-lavender' : undefined} />
              {n.label}
              {n.badge === 'approvals' && approvals > 0 ? <span className="tabular absolute top-2 right-[calc(50%-20px)] rounded-full bg-warning px-1.5 text-[10px] font-bold text-[#1a1206]">{approvals}</span> : null}
            </Link>
          );
        })}
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
