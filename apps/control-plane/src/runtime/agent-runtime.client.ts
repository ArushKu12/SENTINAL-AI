import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface RemediationProposal {
  action: string;
  target_service: string;
  target_namespace: string;
  replicas?: number | null;
  pod?: string | null;
  rationale: string;
  expected_effect: string;
  risk: 'low' | 'medium' | 'high';
  supporting_evidence: string[];
}

export interface RcaReport {
  status: 'identified' | 'probable' | 'inconclusive';
  summary: string;
  impact: string;
  root_cause: {
    statement: string;
    category: string;
    confidence: number;
    supporting_evidence: string[];
  } | null;
  hypotheses: unknown[];
  recommended_actions: unknown[];
  open_questions: string[];
  proposed_remediations?: RemediationProposal[];
}

export interface InvestigationResultPayload {
  incident_id: string;
  report: RcaReport;
  validation: { warnings: string[]; evidence_is_synthetic: boolean; fallback_used: boolean; confidence_capped: boolean };
  evidence: unknown[];
  stats: Record<string, unknown>;
}

export interface ActionResultPayload {
  action_id: string;
  status: 'succeeded' | 'failed' | 'rejected';
  message: string;
  executor: string;
  details: Record<string, unknown>;
  duration_ms: number;
}

export interface VerificationPayload {
  incident_id: string;
  status: 'recovered' | 'not_recovered' | 'inconclusive';
  summary: string;
  evidence: unknown[];
}

/** Errors worth retrying (network, timeout, 5xx) vs. ones that will fail again (4xx). */
export class AgentRuntimeError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** The only place the control plane talks HTTP to the agent runtime. */
@Injectable()
export class AgentRuntimeClient {
  private readonly logger = new Logger(AgentRuntimeClient.name);
  private readonly baseUrl: string;
  private readonly investigationTimeoutMs: number;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('AGENT_RUNTIME_URL') ?? 'http://localhost:8001').replace(/\/$/, '');
    // Local LLM investigations take minutes; keep this generous.
    this.investigationTimeoutMs = Number(config.get('INVESTIGATION_TIMEOUT_MS') ?? 600_000);
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body: unknown, timeoutMs: number): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/v1${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      throw new AgentRuntimeError(`agent runtime unreachable (${reason})`, true);
    }
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 500);
      throw new AgentRuntimeError(`agent runtime HTTP ${res.status}: ${text}`, res.status >= 500);
    }
    return (await res.json()) as T;
  }

  async investigate(incidentId: string, context: Record<string, unknown>): Promise<InvestigationResultPayload> {
    const body = await this.request<InvestigationResultPayload>(
      'POST',
      '/investigate',
      { incident_id: incidentId, incident_context: context },
      this.investigationTimeoutMs,
    );
    if (!body?.report?.status) throw new AgentRuntimeError('agent runtime returned a malformed result', false);
    this.logger.log(`investigation for ${incidentId} returned status=${body.report.status}`);
    return body;
  }

  executeAction(input: {
    actionId: string;
    action: string;
    service: string;
    namespace: string;
    replicas?: number | null;
    pod?: string | null;
  }): Promise<ActionResultPayload> {
    return this.request<ActionResultPayload>(
      'POST',
      '/actions/execute',
      {
        action_id: input.actionId, // the runtime dedupes on this: a retried call never runs twice
        action: input.action,
        target_service: input.service,
        target_namespace: input.namespace,
        replicas: input.replicas ?? null,
        pod: input.pod ?? null,
      },
      120_000,
    );
  }

  verify(incidentId: string, service: string, namespace: string): Promise<VerificationPayload> {
    return this.request<VerificationPayload>('POST', '/verify', { incident_id: incidentId, service, namespace }, 60_000);
  }

  integrations(): Promise<Record<string, unknown>> {
    return this.request('GET', '/integrations', undefined, 15_000);
  }

  catalog(): Promise<Record<string, unknown>> {
    return this.request('GET', '/actions/catalog', undefined, 15_000);
  }
}
