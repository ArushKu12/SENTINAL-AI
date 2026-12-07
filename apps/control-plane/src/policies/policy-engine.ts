/**
 * Pure policy evaluation: no I/O, so every rule is unit-testable.
 *
 * Two layers decide whether an action runs:
 *  1. Ordered rules (first enabled match wins), editable in the UI.
 *  2. The autonomy mode, a global ceiling on top of the rules:
 *       OFF        no actions are proposed at all (investigate only)
 *       SUPERVISED rules apply, but AUTO_APPROVE is downgraded to REQUIRE_APPROVAL
 *       AUTONOMOUS rules apply as written
 * DENY always wins, and anything unmatched requires approval (safe default).
 */

export type Decision = 'AUTO_APPROVE' | 'REQUIRE_APPROVAL' | 'DENY';
export type AutonomyMode = 'OFF' | 'SUPERVISED' | 'AUTONOMOUS';
export const AUTONOMY_MODES: AutonomyMode[] = ['OFF', 'SUPERVISED', 'AUTONOMOUS'];

const RISK_ORDER = { low: 0, medium: 1, high: 2 } as const;
type Risk = keyof typeof RISK_ORDER;

export interface RuleLike {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  actionTypes: string[];
  environments: string[];
  severities: string[];
  maxRisk: string | null;
  minConfidence: number | null;
  decision: Decision;
}

export interface ActionFacts {
  actionType: string;
  environment: string;
  severity: string;
  risk: string;
  confidence: number | null;
}

export interface PolicyResult {
  decision: Decision;
  ruleId: string | null;
  reason: string;
}

const norm = (s: string) => s.trim().toLowerCase();

export function ruleMatches(rule: RuleLike, f: ActionFacts): boolean {
  if (!rule.enabled) return false;
  if (rule.actionTypes.length && !rule.actionTypes.includes(f.actionType)) return false;
  if (rule.environments.length && !rule.environments.map(norm).includes(norm(f.environment))) return false;
  if (rule.severities.length && !rule.severities.map(norm).includes(norm(f.severity))) return false;
  if (rule.maxRisk) {
    const actual = RISK_ORDER[f.risk as Risk] ?? RISK_ORDER.high; // unknown risk = treat as high
    if (actual > (RISK_ORDER[rule.maxRisk as Risk] ?? -1)) return false;
  }
  if (rule.minConfidence != null && (f.confidence ?? 0) < rule.minConfidence) return false;
  return true;
}

export function evaluatePolicy(rules: RuleLike[], facts: ActionFacts, mode: AutonomyMode): PolicyResult {
  const ordered = [...rules].sort((a, b) => a.priority - b.priority);
  const match = ordered.find((r) => ruleMatches(r, facts));
  let result: PolicyResult = match
    ? { decision: match.decision, ruleId: match.id, reason: `matched rule "${match.name}"` }
    : { decision: 'REQUIRE_APPROVAL', ruleId: null, reason: 'no rule matched; approval required by default' };

  if (result.decision === 'AUTO_APPROVE' && mode !== 'AUTONOMOUS') {
    result = { ...result, decision: 'REQUIRE_APPROVAL', reason: `${result.reason}; downgraded to approval by ${mode} mode` };
  }
  return result;
}

/** Seeded on first boot so a fresh install is safe and useful out of the box. */
export const DEFAULT_RULES: Omit<RuleLike, 'id' | 'enabled'>[] = [
  {
    name: 'Production changes need a human',
    priority: 10,
    actionTypes: [],
    environments: ['production', 'prod'],
    severities: [],
    maxRisk: null,
    minConfidence: null,
    decision: 'REQUIRE_APPROVAL',
  },
  {
    name: 'Auto-restart when the cause is clear and the risk is low',
    priority: 20,
    actionTypes: ['restart_workload', 'delete_pod'],
    environments: [],
    severities: [],
    maxRisk: 'low',
    minConfidence: 0.7,
    decision: 'AUTO_APPROVE',
  },
  {
    name: 'Rollbacks and scaling need approval',
    priority: 30,
    actionTypes: ['rollback_workload', 'scale_workload'],
    environments: [],
    severities: [],
    maxRisk: null,
    minConfidence: null,
    decision: 'REQUIRE_APPROVAL',
  },
];
