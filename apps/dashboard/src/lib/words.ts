/**
 * Plain-language labels for everything the API calls by a technical name.
 * The API values stay the same; only what people read changes.
 */
import type { ActionStatus, AutonomyMode, IncidentStatus, Signal } from './types';

export const STATUS_LABEL: Record<IncidentStatus, string> = {
  OPEN: 'New',
  INVESTIGATING: 'Investigating',
  REMEDIATING: 'Fixing',
  VERIFYING: 'Checking the fix',
  RESOLVED: 'Resolved',
  FAILED: 'Failed',
};

export const ACTION_STATUS_LABEL: Record<ActionStatus, string> = {
  PENDING_APPROVAL: 'Waiting for you',
  APPROVED: 'Approved, starting',
  REJECTED: 'Rejected',
  EXECUTING: 'Running now',
  SUCCEEDED: 'Done',
  FAILED: 'Failed',
};

export const MODE: Record<AutonomyMode, { name: string; short: string; text: string }> = {
  OFF: { name: 'Watch only', short: 'Watch only', text: 'The AI investigates and explains. It never suggests or runs a fix.' },
  SUPERVISED: { name: 'Ask me first', short: 'Ask me first', text: 'The AI suggests fixes, and every fix waits for your click.' },
  AUTONOMOUS: {
    name: 'Auto-fix',
    short: 'Auto-fix on',
    text: 'Safe fixes that your rules allow run on their own. Everything else still waits for you.',
  },
};

export const SIGNAL_LABEL: Record<Signal, string> = {
  anomalous: 'problem',
  normal: 'normal',
  unknown: 'no data',
  error: "couldn't check",
};

export const ACTION_LABEL: Record<string, string> = {
  restart_workload: 'Restart the app',
  scale_workload: 'Change number of copies',
  rollback_workload: 'Go back to previous version',
  delete_pod: 'Replace one broken copy',
};
export const actionLabel = (t: string) => ACTION_LABEL[t] ?? t.replace(/_/g, ' ');

export const DECISION_LABEL: Record<string, string> = {
  AUTO_APPROVE: 'Runs on its own',
  REQUIRE_APPROVAL: 'Needs your approval',
  DENY: 'Never allowed',
};

/** Event types as a person would say them. */
export const EVENT_LABEL: Record<string, string> = {
  INCIDENT_CREATED: 'Incident opened',
  ALERT_RECEIVED: 'Alarm received',
  ALERT_STATUS_CHANGED: 'Alarm changed',
  INVESTIGATION_QUEUED: 'AI investigation queued',
  INVESTIGATION_COMPLETED: 'AI finished investigating',
  INVESTIGATION_FAILED: 'AI investigation failed',
  ACTION_PROPOSED: 'Fix suggested',
  ACTION_APPROVED: 'Fix approved',
  ACTION_REJECTED: 'Fix rejected',
  ACTION_EXECUTING: 'Fix running',
  ACTION_SUCCEEDED: 'Fix finished',
  ACTION_FAILED: 'Fix failed',
  VERIFICATION_PASSED: 'Check passed: service recovered',
  VERIFICATION_FAILED: 'Check: not recovered yet',
  REMEDIATION_SKIPPED: 'No automatic fix',
  STATUS_CHANGED: 'Status changed',
};
