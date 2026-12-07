import clsx from 'clsx';
import { Check, X } from 'lucide-react';

import type { IncidentDetail } from '../lib/types';

const STEPS = [
  { key: 'detected', label: 'Alarm' },
  { key: 'investigating', label: 'Investigating' },
  { key: 'decided', label: 'Fix' },
  { key: 'verifying', label: 'Checking' },
  { key: 'resolved', label: 'Resolved' },
] as const;

/**
 * Derives the lifecycle position from the incident's real state rather than
 * a single status field: an incident can be INVESTIGATING again after a failed
 * verification, and the stepper should show that it got as far as verifying.
 */
function position(i: IncidentDetail): { current: number; failed: boolean } {
  if (i.status === 'RESOLVED') return { current: 5, failed: false };
  if (i.status === 'FAILED') return { current: 1, failed: true };
  if (i.status === 'VERIFYING') return { current: 3, failed: false };
  if (i.status === 'REMEDIATING') return { current: 2, failed: false };
  const inv = i.investigations[0];
  if (i.actions.some((a) => a.status === 'PENDING_APPROVAL')) return { current: 2, failed: false };
  if (inv && (inv.status === 'RUNNING' || inv.status === 'QUEUED')) return { current: 1, failed: false };
  if (inv?.status === 'COMPLETED') return { current: 2, failed: false };
  return { current: i.status === 'OPEN' ? 0 : 1, failed: false };
}

export function Lifecycle({ incident }: { incident: IncidentDetail }) {
  const { current, failed } = position(incident);
  return (
    <div className="flex items-center">
      {STEPS.map((s, idx) => {
        const done = idx < current;
        const active = idx === current && current < STEPS.length;
        return (
          <div key={s.key} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={clsx(
                  'flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold transition-all',
                  done && 'border-emerald-400/60 bg-emerald-400/15 text-emerald-300',
                  active && !failed && 'border-brand bg-brand/10 text-brand shadow-[0_0_0_4px_rgba(52,211,153,0.12)]',
                  active && failed && 'border-rose-400/60 bg-rose-400/10 text-rose-300',
                  !done && !active && 'border-line-strong text-mute',
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : active && failed ? <X className="h-3.5 w-3.5" /> : idx + 1}
              </div>
              <span className={clsx('text-[11px] whitespace-nowrap', done || active ? 'text-soft' : 'text-mute')}>{s.label}</span>
            </div>
            {idx < STEPS.length - 1 && (
              <div className="mx-2 mb-5 h-px flex-1 bg-line">
                <div className={clsx('h-px bg-emerald-400/60 transition-all duration-700', done ? 'w-full' : 'w-0')} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
