export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'REMEDIATING' | 'VERIFYING' | 'RESOLVED' | 'FAILED';
export type ActionStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'EXECUTING' | 'SUCCEEDED' | 'FAILED';
export type PolicyDecision = 'AUTO_APPROVE' | 'REQUIRE_APPROVAL' | 'DENY';
export type AutonomyMode = 'OFF' | 'SUPERVISED' | 'AUTONOMOUS';
export type Signal = 'anomalous' | 'normal' | 'unknown' | 'error';

export interface Incident {
  id: string;
  incidentKey: string;
  title: string;
  description: string | null;
  service: string;
  severity: Severity;
  status: IncidentStatus;
  environment: string;
  startedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { alerts: number; incidentEvents: number; actions: number };
}

export interface IncidentEvent {
  id: string;
  eventType: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  incident?: Pick<Incident, 'id' | 'incidentKey' | 'title' | 'service'>;
}

export interface Alert {
  id: string;
  alertName: string;
  status: 'FIRING' | 'RESOLVED';
  startsAt: string;
  receivedCount: number;
  payload: { labels?: Record<string, string>; annotations?: Record<string, string> };
}

export interface Evidence {
  id: string;
  tool: string;
  source: string;
  kind: string;
  target: Record<string, string>;
  signal: Signal;
  summary: string;
  data: unknown;
  synthetic: boolean;
  collected_at: string;
}

export interface Hypothesis {
  statement: string;
  likelihood: number;
  supporting_evidence: string[];
  contradicting_evidence: string[];
}

export interface RcaReport {
  status: 'identified' | 'probable' | 'inconclusive';
  summary: string;
  impact: string;
  root_cause: { statement: string; category: string; confidence: number; supporting_evidence: string[] } | null;
  hypotheses: Hypothesis[];
  recommended_actions: { action: string; rationale: string; kind: string; risk: string; requires_human_approval: boolean }[];
  open_questions: string[];
}

export interface Investigation {
  id: string;
  incidentId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  trigger: 'AUTO' | 'MANUAL';
  attempts: number;
  rcaStatus: string | null;
  rootCause: string | null;
  category: string | null;
  confidence: number | null;
  report?: RcaReport | null;
  evidence?: Evidence[] | null;
  validation?: { warnings: string[]; evidence_is_synthetic: boolean; fallback_used: boolean; confidence_capped: boolean } | null;
  stats?: { iterations: number; tool_calls: number; duration_ms: number; model: string; integrations: Record<string, string> } | null;
  error: string | null;
  queuedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface RemediationAction {
  id: string;
  incidentId: string;
  investigationId: string | null;
  actionType: string;
  targetService: string;
  targetNamespace: string;
  params: { replicas?: number | null; pod?: string | null } | null;
  rationale: string;
  expectedEffect: string | null;
  risk: 'low' | 'medium' | 'high';
  confidence: number | null;
  supportingEvidence: string[];
  status: ActionStatus;
  policyDecision: PolicyDecision;
  policyReason: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  result: { message?: string; executor?: string; details?: Record<string, unknown> } | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  incident?: Pick<Incident, 'id' | 'incidentKey' | 'title' | 'service' | 'environment' | 'severity' | 'status'>;
}

export interface Verification {
  id: string;
  actionId: string | null;
  status: 'PENDING' | 'RUNNING' | 'RECOVERED' | 'NOT_RECOVERED' | 'INCONCLUSIVE' | 'FAILED';
  attempt: number;
  dueAt: string;
  summary: string | null;
  evidence: Evidence[] | null;
  completedAt: string | null;
}

export interface IncidentDetail extends Incident {
  alerts: Alert[];
  incidentEvents: IncidentEvent[];
  investigations: Investigation[];
  actions: RemediationAction[];
  verifications: Verification[];
  attention: Attention | null;
}

export interface PolicyRule {
  id: string;
  name: string;
  description: string | null;
  priority: number;
  enabled: boolean;
  actionTypes: string[];
  environments: string[];
  severities: string[];
  maxRisk: string | null;
  minConfidence: number | null;
  decision: PolicyDecision;
}

export interface Overview {
  autonomyMode: AutonomyMode;
  incidents: { byStatus: Record<IncidentStatus, number>; active: number };
  pendingApprovals: number;
  needsYou: number;
  last30d: {
    resolved: number;
    autoResolved: number;
    mttrSeconds: number | null;
    investigations: number;
    avgInvestigationSeconds: number | null;
    avgConfidence: number | null;
  };
  trend: { day: string; incidents: number }[];
  recentActivity: IncidentEvent[];
}

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  entityType: string;
  entityId: string | null;
  incidentId: string | null;
  details: unknown;
  createdAt: string;
}

export interface Paginated<T> {
  data: T[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

export interface CatalogAction {
  type: string;
  title: string;
  description: string;
  default_risk: string;
  reversible: boolean;
  params: Record<string, string>;
  available: boolean;
}

export interface SystemIntegrations {
  runtime: string;
  mode: string;
  providers: { metrics: string; cluster: string; executor: string };
  remediation_enabled: boolean;
  supported_actions: string[];
  health: Record<string, Record<string, unknown>>;
  catalog: { remediation_enabled: boolean; executor: string; actions: CatalogAction[] };
}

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

export interface AttentionItem {
  incident: Pick<Incident, 'id' | 'incidentKey' | 'title' | 'service' | 'environment' | 'severity' | 'status' | 'startedAt'>;
  attention: Attention;
}
