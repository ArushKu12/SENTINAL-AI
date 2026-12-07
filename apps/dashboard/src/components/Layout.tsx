import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Activity,
  BellRing,
  ChevronDown,
  CircleHelp,
  FlaskConical,
  LayoutDashboard,
  Moon,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Siren,
  Sun,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { api } from '../lib/api';
import type { AutonomyMode, Overview } from '../lib/types';
import { useTheme } from '../lib/theme';
import { MODE } from '../lib/words';
import { startTour, TourOverlay } from './Tour';

const NAV = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true, tour: 'nav-home' },
  { to: '/needs-you', label: 'Needs you', icon: BellRing, badge: true, tour: 'nav-needs-you' },
  { to: '/incidents', label: 'Incidents', icon: Siren, tour: 'nav-incidents' },
  { to: '/policies', label: 'Rules', icon: ShieldCheck, tour: 'nav-rules' },
  { to: '/integrations', label: 'Connections', icon: Plug, tour: 'nav-connections' },
  { to: '/audit', label: 'Activity log', icon: ScrollText, tour: 'nav-audit' },
  { to: '/settings', label: 'Settings', icon: Settings, tour: 'nav-settings' },
];

const MODE_STYLE: Record<AutonomyMode, string> = {
  OFF: 'text-zinc-400 border-zinc-600/50',
  SUPERVISED: 'text-amber-300 border-amber-500/30',
  AUTONOMOUS: 'text-emerald-300 border-emerald-500/30',
};

export function Layout() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview'), refetchInterval: 5000 });
  const pending = overview.data?.needsYou ?? 0;
  const location = useLocation();

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-ink/60 px-3 py-5 md:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <img src="/sentinel.svg" className="h-8 w-8" alt="" />
          <div>
            <div className="text-[15px] font-semibold tracking-tight text-white">SENTINEL</div>
            <div className="text-[11px] text-mute">Autonomous SRE</div>
          </div>
        </div>
        <nav className="space-y-0.5">
          {NAV.map(({ to, label, icon: Icon, end, badge, tour }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-tour={tour}
              className={({ isActive }) =>
                clsx(
                  'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                  isActive ? 'bg-panel-2 text-white shadow-[inset_0_0_0_1px_var(--color-line)]' : 'text-mute hover:bg-panel hover:text-soft',
                )
              }
            >
              <Icon className="h-4 w-4" />
              <span className="flex-1">{label}</span>
              {badge && pending > 0 && (
                <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-on-accent" title="Incidents waiting for a person">
                  {pending}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3 px-2">
          <button
            onClick={() => startTour('main')}
            className="flex items-center gap-2 text-xs text-mute hover:text-soft"
          >
            <CircleHelp className="h-3.5 w-3.5" /> Show me around
          </button>
          <div className="flex items-center gap-2 text-[11px] text-mute">
            <span className={clsx('h-2 w-2 rounded-full', overview.isError ? 'bg-rose-400' : 'live-dot bg-brand')} />
            {overview.isError ? "Can't reach the SENTINEL server" : 'Live · updates by itself'}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line bg-ink/40 px-6 backdrop-blur">
          <div className="flex items-center gap-2 text-xs text-mute">
            <Activity className="h-3.5 w-3.5 text-brand" />
            <span>
              <span className="text-white">{overview.data?.incidents.active ?? '–'}</span> open incidents
            </span>
            <span className="text-line-strong">·</span>
            <NavLink to="/needs-you" className={clsx(pending > 0 ? 'text-amber-300' : '', 'hover:text-white')}>
              <span className={pending > 0 ? 'font-semibold text-amber-300' : 'text-white'}>{pending}</span> need you
            </NavLink>
          </div>
          <div className="flex items-center gap-3">
            {overview.data && (
              <NavLink
                to="/policies"
                data-tour="mode-pill"
                title={MODE[overview.data.autonomyMode].text}
                className={clsx('rounded-full border px-2.5 py-1 text-[11px] font-semibold', MODE_STYLE[overview.data.autonomyMode])}
              >
                Mode: {MODE[overview.data.autonomyMode].short}
              </NavLink>
            )}
            <SimulateMenu />
            <ThemeToggle />
            <button
              data-tour="help"
              onClick={() => startTour(location.pathname.startsWith('/incidents/') ? 'incident' : 'main')}
              title="Show me around this page"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong text-mute hover:text-white"
            >
              <CircleHelp className="h-4 w-4" />
            </button>
          </div>
        </header>
        <main className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl px-6 py-8">
            <Outlet />
          </div>
        </main>
      </div>
      <TourOverlay />
    </div>
  );
}

function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      data-tour="theme"
      onClick={toggle}
      title={`Switch to ${next} mode`}
      aria-label={`Switch to ${next} mode`}
      className="flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong text-mute hover:text-white"
    >
      {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

interface Scenario {
  id: string;
  alertname: string;
  labels: Record<string, string>;
  annotations: { summary: string };
}

function SimulateMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const scenarios = useQuery({
    queryKey: ['demo-scenarios'],
    queryFn: () => api<{ enabled: boolean; scenarios: Scenario[] }>('/demo/scenarios'),
    staleTime: Infinity,
  });
  const fire = useMutation({
    mutationFn: (scenario: string) =>
      api<{ results: { incidentId?: string }[] }>('/demo/incidents', { method: 'POST', json: { scenario } }),
    onSuccess: (res) => {
      setOpen(false);
      qc.invalidateQueries();
      const id = res.results.find((r) => r.incidentId)?.incidentId;
      if (id) navigate(`/incidents/${id}`);
    },
  });

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (!scenarios.data?.enabled) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        data-tour="simulate"
        onClick={() => setOpen(!open)}
        className="inline-flex h-8 items-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 text-xs font-medium text-violet-200 hover:bg-violet-500/20"
      >
        <FlaskConical className="h-3.5 w-3.5" /> Try a demo alarm <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 overflow-hidden rounded-xl border border-line-strong bg-panel shadow-2xl">
          <div className="border-b border-line px-4 py-2.5 text-[11px] uppercase tracking-wider text-mute">Send a fake alarm (demo mode)</div>
          {scenarios.data.scenarios.map((s) => (
            <button
              key={s.id}
              disabled={fire.isPending}
              onClick={() => fire.mutate(s.id)}
              className="block w-full px-4 py-3 text-left hover:bg-panel-2 disabled:opacity-50"
            >
              <div className="text-[13px] font-medium text-white">{s.alertname}</div>
              <div className="mt-0.5 text-xs text-mute">{s.annotations.summary}</div>
            </button>
          ))}
          {fire.isError && <div className="px-4 py-2 text-xs text-rose-300">{(fire.error as Error).message}</div>}
        </div>
      )}
    </div>
  );
}
