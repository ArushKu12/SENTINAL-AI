import clsx from 'clsx';
import {
  AlertTriangle,
  Bell,
  Brain,
  CheckCircle2,
  CircleDot,
  Gavel,
  Play,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { human, timeAgo } from '../lib/format';
import { EVENT_LABEL } from '../lib/words';
import type { IncidentEvent } from '../lib/types';

/** Maps incident event types to an icon and color. Unknown types fall back to a neutral dot. */
function style(type: string): { icon: typeof Bell; color: string } {
  if (type.startsWith('ALERT')) return { icon: Bell, color: 'text-rose-300' };
  if (type === 'INCIDENT_CREATED') return { icon: AlertTriangle, color: 'text-rose-300' };
  if (type.startsWith('INVESTIGATION_FAILED')) return { icon: XCircle, color: 'text-rose-300' };
  if (type.startsWith('INVESTIGATION')) return { icon: Brain, color: 'text-violet-300' };
  if (type === 'ACTION_PROPOSED') return { icon: Gavel, color: 'text-amber-300' };
  if (type === 'ACTION_APPROVED') return { icon: ShieldCheck, color: 'text-sky-300' };
  if (type === 'ACTION_REJECTED' || type === 'REMEDIATION_SKIPPED') return { icon: ShieldAlert, color: 'text-zinc-400' };
  if (type === 'ACTION_EXECUTING') return { icon: Play, color: 'text-violet-300' };
  if (type === 'ACTION_SUCCEEDED' || type === 'VERIFICATION_PASSED') return { icon: CheckCircle2, color: 'text-emerald-300' };
  if (type.endsWith('FAILED')) return { icon: XCircle, color: 'text-rose-300' };
  if (type.includes('RESOLVED')) return { icon: CheckCircle2, color: 'text-emerald-300' };
  return { icon: CircleDot, color: 'text-mute' };
}

export function Timeline({ events, showIncident = false }: { events: IncidentEvent[]; showIncident?: boolean }) {
  return (
    <ol className="relative">
      {events.map((e, i) => {
        const { icon: Icon, color } = style(e.eventType);
        return (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < events.length - 1 && <span className="absolute top-7 bottom-0 left-[13px] w-px bg-line" />}
            <span className={clsx('relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-panel', color)}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[12px] font-medium text-white">{EVENT_LABEL[e.eventType] ?? human(e.eventType)}</span>
                <span className="shrink-0 text-[11px] text-mute" title={new Date(e.createdAt).toLocaleString()}>
                  {timeAgo(e.createdAt)}
                </span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-mute">{e.message}</p>
              {showIncident && e.incident && (
                <Link to={`/incidents/${e.incident.id}`} className="mt-0.5 inline-block font-mono text-[11px] text-soft hover:text-brand">
                  {e.incident.incidentKey} · {e.incident.service}
                </Link>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
