import { useMutation, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, RotateCcw, Scale, Trash2, X, Zap } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { api, settings } from '../lib/api';
import { pct, timeAgo } from '../lib/format';
import type { RemediationAction } from '../lib/types';
import { actionLabel, DECISION_LABEL } from '../lib/words';
import { ActionStatusBadge, Badge, Button } from './ui';

const ICON: Record<string, typeof Zap> = {
  restart_workload: RotateCcw,
  scale_workload: Scale,
  rollback_workload: RotateCcw,
  delete_pod: Trash2,
};

const RISK = {
  low: { tone: 'green', text: 'Low risk' },
  medium: { tone: 'amber', text: 'Medium risk' },
  high: { tone: 'red', text: 'High risk' },
} as const;

export function ActionCard({ action, showIncident = false }: { action: RemediationAction; showIncident?: boolean }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      api(`/actions/${action.id}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
        json: { actor: settings.actor, note: note || undefined },
      }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const Icon = ICON[action.actionType] ?? Zap;
  const pending = action.status === 'PENDING_APPROVAL';
  const extra = [
    action.params?.replicas != null && `to ${action.params.replicas} copies`,
    action.params?.pod && `copy ${action.params.pod}`,
  ].filter(Boolean);
  const risk = RISK[action.risk] ?? { tone: 'neutral' as const, text: action.risk };

  return (
    <div
      data-tour="fix-card"
      className={clsx(
        'rounded-xl border p-4 transition-colors',
        pending ? 'border-amber-500/30 bg-amber-500/[0.04]' : 'border-line bg-panel-2/40',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-ink/60">
            <Icon className="h-4 w-4 text-soft" />
          </div>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-white">
              {actionLabel(action.actionType)} {extra.length > 0 && <span className="font-normal text-soft">({extra.join(', ')})</span>}
            </div>
            <div className="mt-0.5 font-mono text-xs text-mute">
              on {action.targetService}
              {action.targetNamespace && action.targetNamespace !== 'default' && ` · ${action.targetNamespace}`}
            </div>
            {showIncident && action.incident && (
              <Link to={`/incidents/${action.incidentId}`} className="mt-0.5 block text-xs text-mute hover:text-brand">
                For: {action.incident.title} →
              </Link>
            )}
          </div>
        </div>
        <ActionStatusBadge status={action.status} />
      </div>

      <div className="mt-3 space-y-1.5 text-[13px] leading-relaxed">
        <p className="text-soft">
          <span className="text-mute">Why: </span>
          {action.rationale}
        </p>
        {action.expectedEffect && (
          <p className="text-soft">
            <span className="text-mute">What should happen: </span>
            {action.expectedEffect}
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={risk.tone}>{risk.text}</Badge>
        {action.confidence != null && <Badge>AI is {pct(action.confidence)} sure</Badge>}
        <span className="text-mute" title={action.policyReason}>
          Your rules: {DECISION_LABEL[action.policyDecision] ?? action.policyDecision}
        </span>
      </div>

      {pending && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="mb-2 text-xs text-mute">
            Approve to run this fix now. SENTINEL will then check that the service really recovered.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note (optional)"
              className="h-9 min-w-40 flex-1 rounded-lg border border-line-strong bg-ink/60 px-3 text-[13px] text-white outline-none placeholder:text-mute focus:border-brand/60"
            />
            <Button variant="danger" onClick={() => decide.mutate(false)} loading={decide.isPending && decide.variables === false}>
              <X className="h-3.5 w-3.5" /> Reject
            </Button>
            <Button variant="primary" onClick={() => decide.mutate(true)} loading={decide.isPending && decide.variables === true}>
              <Check className="h-3.5 w-3.5" /> Approve & run
            </Button>
          </div>
          {decide.isError && <div className="mt-2 text-xs text-rose-300">{(decide.error as Error).message}</div>}
        </div>
      )}

      {(action.decidedBy || action.result || action.error) && (
        <div className="mt-3 space-y-1 border-t border-line pt-3 text-xs text-mute">
          {action.decidedBy && (
            <div>
              {action.status === 'REJECTED' ? 'Rejected' : 'Approved'} by{' '}
              <span className="text-soft">{action.decidedBy.replace(/^user:/, '')}</span> {timeAgo(action.decidedAt)}
              {action.decisionNote && <> · “{action.decisionNote}”</>}
            </div>
          )}
          {action.result?.message && <div className="text-emerald-300/90">✓ {action.result.message}</div>}
          {action.error && <div className="text-rose-300">✗ {action.error}</div>}
        </div>
      )}
    </div>
  );
}
