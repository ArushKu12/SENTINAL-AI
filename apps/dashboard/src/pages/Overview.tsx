import { useQuery } from '@tanstack/react-query';
import { Activity, BellRing, Bot, CheckCircle2, Clock, Gauge, ShieldCheck, Siren, Sparkles, Timer } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useTour } from '../components/Tour';
import { Timeline } from '../components/Timeline';
import { Card, CardHeader, Empty, ErrorBox, Loading, PageHeader, StatusBadge, SeverityBadge } from '../components/ui';
import { api } from '../lib/api';
import { duration, pct, timeAgo } from '../lib/format';
import type { AttentionItem, Incident, IncidentStatus, Overview, Paginated } from '../lib/types';
import { STATUS_LABEL } from '../lib/words';
import { AttentionList } from './NeedsYou';

const STATUS_ORDER: IncidentStatus[] = ['OPEN', 'INVESTIGATING', 'REMEDIATING', 'VERIFYING', 'RESOLVED', 'FAILED'];
const STATUS_BAR: Record<IncidentStatus, string> = {
  OPEN: 'bg-rose-400',
  INVESTIGATING: 'bg-violet-400',
  REMEDIATING: 'bg-amber-400',
  VERIFYING: 'bg-sky-400',
  RESOLVED: 'bg-emerald-400',
  FAILED: 'bg-zinc-500',
};

export function OverviewPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview'), refetchInterval: 5000 });
  const active = useQuery({
    queryKey: ['incidents', 'active'],
    queryFn: () => api<Paginated<Incident>>('/incidents?limit=8'),
    refetchInterval: 5000,
  });
  const attention = useQuery({
    queryKey: ['attention'],
    queryFn: () => api<AttentionItem[]>('/incidents/attention'),
    refetchInterval: 4000,
  });
  useTour('main');

  if (overview.isLoading) return <Loading />;
  if (overview.isError) return <ErrorBox error={overview.error} />;
  const o = overview.data!;
  const total = STATUS_ORDER.reduce((n, s) => n + (o.incidents.byStatus[s] ?? 0), 0);
  const autoShare = o.last30d.resolved ? o.last30d.autoResolved / o.last30d.resolved : null;

  return (
    <>
      <PageHeader
        title="Home"
        sub="SENTINEL turns alarms into incidents, finds the cause, suggests a fix and checks it worked. Here is where things stand."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi icon={<Siren />} label="Open incidents" value={o.incidents.active} hint={`${total} in total`} accent={o.incidents.active > 0} />
        <Kpi icon={<Timer />} label="Average time to fix" value={duration(o.last30d.mttrSeconds)} hint="from alarm to resolved · last 30 days" />
        <Kpi
          icon={<Bot />}
          label="Fixed by SENTINEL"
          value={pct(autoShare)}
          hint={`${o.last30d.autoResolved} of ${o.last30d.resolved} resolved incidents · 30 days`}
        />
        <Kpi
          icon={<Sparkles />}
          label="AI investigation time"
          value={duration(o.last30d.avgInvestigationSeconds)}
          hint={`average · AI was ${pct(o.last30d.avgConfidence)} sure on average`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className={attention.data?.length ? 'border-amber-500/25' : ''}>
            <div data-tour="needs-you-card">
              <CardHeader
                icon={<BellRing className={attention.data?.length ? 'h-4 w-4 text-amber-300' : 'h-4 w-4'} />}
                title={attention.data?.length ? `Needs you (${attention.data.length})` : 'Needs you'}
                sub="Incidents waiting for a person, and why."
                right={
                  <Link to="/needs-you" className="text-xs text-mute hover:text-white">
                    Open →
                  </Link>
                }
              />
            </div>
            {attention.data?.length ? (
              <AttentionList items={attention.data.slice(0, 5)} />
            ) : (
              <div className="flex items-center gap-3 px-5 py-4 text-[13px] text-soft">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Nothing needs you right now.
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              icon={<Activity className="h-4 w-4" />}
              title="Latest incidents"
              right={
                <Link to="/incidents" className="text-xs text-mute hover:text-white">
                  All incidents →
                </Link>
              }
            />
            {active.data?.data.length ? (
              <div className="divide-y divide-line">
                {active.data.data.map((i) => (
                  <Link key={i.id} to={`/incidents/${i.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-panel-2/50">
                    <SeverityBadge severity={i.severity} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium text-white">{i.title}</div>
                      <div className="font-mono text-[11px] text-mute">
                        {i.incidentKey} · {i.service} · {i.environment}
                      </div>
                    </div>
                    <StatusBadge status={i.status} />
                    <span className="w-16 text-right text-[11px] text-mute">{timeAgo(i.startedAt)}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <Empty icon={<ShieldCheck className="h-6 w-6" />} title="All quiet">
                No incidents yet. They appear here when your monitoring sends an alarm. In demo mode, try “Try a demo alarm” at the top.
              </Empty>
            )}
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader icon={<Gauge className="h-4 w-4" />} title="Where incidents are now" />
              <div className="space-y-3 p-5">
                <div className="flex h-2.5 overflow-hidden rounded-full bg-line">
                  {STATUS_ORDER.map((s) =>
                    o.incidents.byStatus[s] ? (
                      <div key={s} className={STATUS_BAR[s]} style={{ width: `${(o.incidents.byStatus[s] / total) * 100}%` }} />
                    ) : null,
                  )}
                </div>
                <div className="grid grid-cols-2 gap-y-2 text-xs">
                  {STATUS_ORDER.map((s) => (
                    <div key={s} className="flex items-center gap-2 text-mute">
                      <span className={`h-2 w-2 rounded-full ${STATUS_BAR[s]}`} />
                      <span className="flex-1">{STATUS_LABEL[s]}</span>
                      <span className="pr-4 font-mono text-soft">{o.incidents.byStatus[s] ?? 0}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
            <Card>
              <CardHeader icon={<Clock className="h-4 w-4" />} title="Incidents · last 14 days" />
              <TrendChart trend={o.trend} />
            </Card>
          </div>
        </div>

        <Card className="self-start">
          <div data-tour="activity">
            <CardHeader icon={<Activity className="h-4 w-4" />} title="Live activity" sub="What SENTINEL is doing right now" />
          </div>
          <div className="scroll-thin max-h-[640px] overflow-y-auto p-5">
            {o.recentActivity.length ? <Timeline events={o.recentActivity} showIncident /> : <Empty title="No activity yet" />}
          </div>
        </Card>
      </div>
    </>
  );
}

function Kpi({ icon, label, value, hint, accent }: { icon: React.ReactNode; label: string; value: React.ReactNode; hint?: string; accent?: boolean }) {
  return (
    <Card className="relative overflow-hidden p-5">
      {accent && <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/70 to-transparent" />}
      <div className="flex items-center gap-2 text-xs text-mute [&_svg]:h-3.5 [&_svg]:w-3.5">
        {icon}
        {label}
      </div>
      <div className="mt-2 text-[28px] font-semibold tracking-tight text-white tabular-nums">{value}</div>
      {hint && <div className="mt-1 truncate text-[11px] text-mute">{hint}</div>}
    </Card>
  );
}

function TrendChart({ trend }: { trend: Overview['trend'] }) {
  // Fill the 14-day window so missing days render as zero-height bars.
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (13 - i));
    const key = d.toISOString().slice(0, 10);
    const hit = trend.find((t) => t.day.slice(0, 10) === key);
    return { key, label: d.toLocaleDateString([], { month: 'short', day: 'numeric' }), n: hit?.incidents ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.n));
  return (
    <div className="p-5">
      <div className="flex h-28 items-end gap-1.5">
        {days.map((d) => (
          <div key={d.key} className="group relative flex h-full flex-1 items-end" title={`${d.label}: ${d.n}`}>
            <div
              className="w-full rounded-t bg-gradient-to-t from-emerald-500/30 to-emerald-400/80 transition-all group-hover:to-emerald-300"
              style={{ height: `${Math.max(d.n ? 6 : 2, (d.n / max) * 100)}%`, opacity: d.n ? 1 : 0.25 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-mute">
        <span>{days[0].label}</span>
        <span>today</span>
      </div>
    </div>
  );
}
