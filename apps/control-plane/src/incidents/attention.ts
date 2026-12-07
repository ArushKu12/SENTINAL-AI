/**
 * "Does this incident need a person right now, and why?"
 *
 * Pure function so the rule is tested in one place and the dashboard never
 * has to re-derive it. An incident needs a person when it is still open and
 * the automation has stopped moving it forward: a fix waits for approval, the
 * AI failed, no safe fix was found, a fix failed or was rejected, or the
 * fix did not bring the service back.
 */

export type AttentionKind =
  | 'approval'
  | 'not_investigated'
  | 'investigation_failed'
  | 'no_fix'
  | 'fix_failed'
  | 'fix_rejected'
  | 'not_recovered'
  | 'review';

export interface Attention {
  kind: AttentionKind;
  reason: string;
}

export interface AttentionInput {
  status: string;
  actions: { status: string }[];
  investigations: { status: string }[]; // newest first
  incidentEvents: { eventType: string }[]; // newest first
}

const ACTIVE = new Set(['OPEN', 'INVESTIGATING']);

const BY_LAST_EVENT: Record<string, Attention> = {
  ACTION_FAILED: { kind: 'fix_failed', reason: 'The fix failed. Check what went wrong, then fix it by hand or re-investigate.' },
  ACTION_REJECTED: { kind: 'fix_rejected', reason: 'The suggested fix was rejected. Decide the next step, or mark it resolved if you fixed it.' },
  REMEDIATION_SKIPPED: { kind: 'no_fix', reason: 'The AI found the likely cause but no safe automatic fix. A person should take it from here.' },
  VERIFICATION_FAILED: { kind: 'not_recovered', reason: "The fix ran, but the service didn't recover. A person should take a look." },
};

export function attentionFor(i: AttentionInput): Attention | null {
  if (!ACTIVE.has(i.status)) return null;

  if (i.actions.some((a) => a.status === 'PENDING_APPROVAL')) {
    return { kind: 'approval', reason: 'A suggested fix is waiting for your approval.' };
  }
  // Automation is busy: a fix is about to run or running.
  if (i.actions.some((a) => a.status === 'APPROVED' || a.status === 'EXECUTING')) return null;

  const inv = i.investigations[0];
  if (!inv) {
    return i.status === 'OPEN'
      ? { kind: 'not_investigated', reason: 'Nobody has looked at this yet. Start an investigation.' }
      : null;
  }
  if (inv.status === 'QUEUED' || inv.status === 'RUNNING') return null; // the AI is working
  if (inv.status === 'FAILED') {
    return { kind: 'investigation_failed', reason: 'The AI investigation failed. Retry it or investigate by hand.' };
  }

  const last = i.incidentEvents.find((e) => e.eventType in BY_LAST_EVENT || e.eventType === 'INVESTIGATION_COMPLETED');
  if (last && last.eventType in BY_LAST_EVENT) return BY_LAST_EVENT[last.eventType];
  return { kind: 'review', reason: 'The AI has finished. Review its findings and decide what to do.' };
}
