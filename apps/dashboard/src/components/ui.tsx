import clsx from 'clsx';
import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type { ActionStatus, IncidentStatus, Severity, Signal } from '../lib/types';
import { ACTION_STATUS_LABEL, SIGNAL_LABEL, STATUS_LABEL } from '../lib/words';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('rounded-xl border border-line bg-panel/80 backdrop-blur-sm', className)}>{children}</div>
  );
}

export function CardHeader({ title, icon, right, sub }: { title: ReactNode; icon?: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[13px] font-semibold tracking-tight text-white">
          {icon && <span className="text-mute">{icon}</span>}
          {title}
        </div>
        {sub && <div className="mt-0.5 text-xs text-mute">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'gray';
const TONES: Record<Tone, string> = {
  neutral: 'border-line-strong bg-panel-2 text-soft',
  green: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  red: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  blue: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  violet: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  gray: 'border-zinc-600/40 bg-zinc-500/10 text-zinc-400',
};

export function Badge({ tone = 'neutral', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap', TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<IncidentStatus, Tone> = {
  OPEN: 'red',
  INVESTIGATING: 'violet',
  REMEDIATING: 'amber',
  VERIFYING: 'blue',
  RESOLVED: 'green',
  FAILED: 'gray',
};
export const StatusBadge = ({ status }: { status: IncidentStatus }) => (
  <Badge tone={STATUS_TONE[status]} dot>
    {STATUS_LABEL[status]}
  </Badge>
);

const SEV_TONE: Record<Severity, Tone> = { CRITICAL: 'red', HIGH: 'amber', MEDIUM: 'blue', LOW: 'gray' };
export const SeverityBadge = ({ severity }: { severity: Severity }) => <Badge tone={SEV_TONE[severity]}>{severity}</Badge>;

const ACTION_TONE: Record<ActionStatus, Tone> = {
  PENDING_APPROVAL: 'amber',
  APPROVED: 'blue',
  REJECTED: 'gray',
  EXECUTING: 'violet',
  SUCCEEDED: 'green',
  FAILED: 'red',
};
export const ActionStatusBadge = ({ status }: { status: ActionStatus }) => (
  <Badge tone={ACTION_TONE[status]} dot>
    {ACTION_STATUS_LABEL[status]}
  </Badge>
);

const SIGNAL_COLOR: Record<Signal, string> = {
  anomalous: 'bg-rose-400',
  normal: 'bg-emerald-400',
  unknown: 'bg-zinc-500',
  error: 'bg-amber-400',
};
export const SignalDot = ({ signal }: { signal: Signal }) => (
  <span title={SIGNAL_LABEL[signal]} className={clsx('inline-block h-2 w-2 shrink-0 rounded-full', SIGNAL_COLOR[signal])} />
);

export function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled,
  loading,
  type = 'button',
  className,
  size = 'md',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-[13px]',
        variant === 'primary' && 'bg-brand text-on-accent shadow-[0_0_0_1px_rgba(52,211,153,0.4),0_8px_24px_-8px_rgba(52,211,153,0.5)] hover:brightness-110',
        variant === 'secondary' && 'border border-line-strong bg-panel-2 text-white hover:border-zinc-500',
        variant === 'danger' && 'border border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20',
        variant === 'ghost' && 'text-mute hover:bg-panel-2 hover:text-white',
        className,
      )}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export function Meter({ value, className }: { value: number | null | undefined; className?: string }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  const color = v >= 0.7 ? 'bg-emerald-400' : v >= 0.4 ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <div className={clsx('h-1.5 w-full overflow-hidden rounded-full bg-line', className)}>
      <div className={clsx('h-full rounded-full transition-all duration-700', color)} style={{ width: `${v * 100}%` }} />
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-mute">{icon}</div>}
      <div className="text-sm font-medium text-white">{title}</div>
      {children && <div className="mt-1 max-w-sm text-xs leading-relaxed text-mute">{children}</div>}
    </div>
  );
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={clsx('h-4 w-4 animate-spin text-mute', className)} />;

export function Loading() {
  return (
    <div className="flex h-64 items-center justify-center">
      <Spinner className="h-5 w-5" />
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-4 py-3 text-sm text-rose-200">
      {error instanceof Error ? error.message : String(error)}
    </div>
  );
}

export function JsonView({ value, maxHeight = 320 }: { value: unknown; maxHeight?: number }) {
  return (
    <pre
      className="scroll-thin overflow-auto rounded-lg border border-line bg-ink/80 p-3 font-mono text-[11.5px] leading-relaxed text-soft"
      style={{ maxHeight }}
    >
      {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function Collapsible({ head, children, defaultOpen = false }: { head: (open: boolean) => ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button onClick={() => setOpen(!open)} className="w-full text-left">
        {head(open)}
      </button>
      {open && children}
    </div>
  );
}

export function PageHeader({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-white">{title}</h1>
        {sub && <p className="mt-1 text-sm text-mute">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** A short plain-language explanation under a heading. */
export function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-mute">{children}</p>;
}
