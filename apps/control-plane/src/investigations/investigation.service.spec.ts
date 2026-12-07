import { ConfigService } from '@nestjs/config';

import { AgentRuntimeError } from '../runtime/agent-runtime.client';
import { buildIncidentContext } from './incident-context.util';
import { InvestigationService } from './investigation.service';

const incident = {
  id: 'inc-1',
  incidentKey: 'INC-2026-ABCD1234',
  title: 'High 5xx rate',
  description: 'payments failing',
  service: 'payments-api',
  environment: 'production',
  severity: 'CRITICAL',
  status: 'OPEN',
  startedAt: new Date('2026-12-05T10:00:00Z'),
  alerts: [
    {
      alertName: 'HighErrorRate',
      status: 'FIRING',
      startsAt: new Date('2026-12-05T10:00:00Z'),
      payload: {
        labels: { namespace: 'prod', cluster: 'eu-1', service: 'payments-api', secret_label: 'x' },
        annotations: { summary: '5xx > 5%' },
      },
    },
  ],
  incidentEvents: [
    { eventType: 'ALERT_RECEIVED', message: 'Alert received', createdAt: new Date() },
    { eventType: 'INVESTIGATION_QUEUED', message: 'queued', createdAt: new Date() },
  ],
};

const result = {
  incident_id: 'inc-1',
  report: {
    status: 'probable',
    summary: 'DB pool exhausted',
    impact: 'payments fail',
    root_cause: { statement: 'DB pool exhaustion', category: 'resource_exhaustion', confidence: 0.7, supporting_evidence: ['E1'] },
    hypotheses: [],
    recommended_actions: [],
    open_questions: [],
  },
  validation: { warnings: [], evidence_is_synthetic: true, fallback_used: false, confidence_capped: false },
  evidence: [{ id: 'E1' }],
  stats: { iterations: 3 },
};

function setup(runtimeImpl: jest.Mock, env: Record<string, string> = {}) {
  const rows = new Map<string, any>();
  const repo = {
    createIfNoneActive: jest.fn(async (incidentId: string, trigger: string) => {
      const active = [...rows.values()].find((r) => r.incidentId === incidentId && ['QUEUED', 'RUNNING'].includes(r.status));
      if (active) return { investigation: active, created: false };
      const row = { id: `inv-${rows.size + 1}`, incidentId, trigger, status: 'QUEUED', attempts: 0 };
      rows.set(row.id, row);
      return { investigation: row, created: true };
    }),
    claim: jest.fn(async (id: string) => {
      const r = rows.get(id);
      if (r?.status !== 'QUEUED') return false;
      r.status = 'RUNNING';
      r.attempts++;
      return true;
    }),
    findById: jest.fn(async (id: string) => ({ ...rows.get(id) })),
    loadIncidentForContext: jest.fn(async () => incident),
    markIncidentInvestigating: jest.fn(async () => true),
    complete: jest.fn(async (id: string, _incidentId: string, data: any) => Object.assign(rows.get(id), data, { status: 'COMPLETED' })),
    requeue: jest.fn(async (id: string) => Object.assign(rows.get(id), { status: 'QUEUED' })),
    fail: jest.fn(async (id: string, _i: string, error: string) => Object.assign(rows.get(id), { status: 'FAILED', error })),
  };
  const config = new ConfigService({ INVESTIGATION_MAX_ATTEMPTS: '2', ...env });
  const remediation = { onInvestigationCompleted: jest.fn() };
  const service = new InvestigationService(repo as any, { investigate: runtimeImpl } as any, remediation as any, config);
  return { service, repo, rows };
}

describe('InvestigationService', () => {
  it('runs an auto investigation and stores the structured result', async () => {
    const runtime = jest.fn().mockResolvedValue(result);
    const { service, repo, rows } = setup(runtime);

    await service.onIncidentCreated('inc-1');
    await service.drain();

    expect(runtime).toHaveBeenCalledWith('inc-1', expect.objectContaining({ service: 'payments-api', namespace: 'prod' }));
    expect(repo.markIncidentInvestigating).toHaveBeenCalledWith('inc-1', 'inv-1');
    expect(repo.complete).toHaveBeenCalledWith(
      'inv-1',
      'inc-1',
      expect.objectContaining({ rcaStatus: 'probable', rootCause: 'DB pool exhaustion', confidence: 0.7, synthetic: true }),
    );
    expect(rows.get('inv-1').status).toBe('COMPLETED');
  });

  it('does not start a second investigation while one is active', async () => {
    let release!: () => void;
    const runtime = jest.fn(() => new Promise((r) => (release = () => r(result))));
    const { service } = setup(runtime);

    const first = await service.request('inc-1', 'MANUAL' as any);
    const second = await service.request('inc-1', 'MANUAL' as any);
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.investigation.id).toBe(first.investigation.id);

    await new Promise((r) => setImmediate(r));
    release();
    await service.drain();
    expect(runtime).toHaveBeenCalledTimes(1);
  });

  it('retries retryable errors then marks FAILED', async () => {
    const runtime = jest.fn().mockRejectedValue(new AgentRuntimeError('agent runtime unreachable', true));
    const { service, repo, rows } = setup(runtime);

    await service.onIncidentCreated('inc-1');
    await service.drain();

    expect(runtime).toHaveBeenCalledTimes(2);
    expect(repo.requeue).toHaveBeenCalledTimes(1);
    expect(rows.get('inv-1').status).toBe('FAILED');
  });

  it('does not retry non-retryable errors', async () => {
    const runtime = jest.fn().mockRejectedValue(new AgentRuntimeError('HTTP 422', false));
    const { service, rows } = setup(runtime);
    await service.onIncidentCreated('inc-1');
    await service.drain();
    expect(runtime).toHaveBeenCalledTimes(1);
    expect(rows.get('inv-1').status).toBe('FAILED');
  });

  it('respects AUTO_INVESTIGATE=false', async () => {
    const runtime = jest.fn();
    const { service, repo } = setup(runtime, { AUTO_INVESTIGATE: 'false' });
    await service.onIncidentCreated('inc-1');
    expect(repo.createIfNoneActive).not.toHaveBeenCalled();
  });
});

describe('buildIncidentContext', () => {
  it('extracts targeting labels and drops investigation events and unknown labels', () => {
    const ctx = buildIncidentContext(incident as any) as any;
    expect(ctx.service).toBe('payments-api');
    expect(ctx.namespace).toBe('prod');
    expect(ctx.cluster).toBe('eu-1');
    expect(ctx.alerts[0].labels).toEqual({ namespace: 'prod', cluster: 'eu-1' });
    expect(ctx.timeline.map((e: any) => e.type)).toEqual(['ALERT_RECEIVED']);
  });
});
