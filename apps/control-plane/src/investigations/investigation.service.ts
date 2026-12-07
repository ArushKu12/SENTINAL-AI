import {
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { TaskQueue } from '../common/task-queue';
import { InvestigationTrigger, Prisma } from '../generated/prisma/client';
import { RemediationService } from '../remediation/remediation.service';
import { AgentRuntimeClient, AgentRuntimeError } from '../runtime/agent-runtime.client';
import { buildIncidentContext } from './incident-context.util';
import { InvestigationRepository } from './investigation.repository';

/**
 * Dispatches incidents to the agent runtime.
 *
 * Design: Postgres is the queue of record (Investigation rows), and an
 * in-process runner with a concurrency limit executes them. That gives
 * durability and crash recovery without adding Redis yet. When we need
 * multiple control-plane replicas sharing work, the runner swaps for
 * BullMQ / pg-boss; the row-level claim already makes double execution safe.
 */
@Injectable()
export class InvestigationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(InvestigationService.name);
  private readonly queue: TaskQueue;
  private stopping = false;

  readonly autoInvestigate: boolean;
  private readonly maxAttempts: number;
  private readonly timeoutMs: number;

  constructor(
    private readonly repository: InvestigationRepository,
    private readonly runtime: AgentRuntimeClient,
    private readonly remediation: RemediationService,
    config: ConfigService,
  ) {
    this.autoInvestigate = String(config.get('AUTO_INVESTIGATE') ?? 'true') !== 'false';
    this.queue = new TaskQueue('investigations', Math.max(1, Number(config.get('INVESTIGATION_CONCURRENCY') ?? 2)));
    this.maxAttempts = Math.max(1, Number(config.get('INVESTIGATION_MAX_ATTEMPTS') ?? 2));
    this.timeoutMs = Number(config.get('INVESTIGATION_TIMEOUT_MS') ?? 600_000);
  }

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const ids = await this.repository.recoverPending(new Date(Date.now() - this.timeoutMs));
      if (ids.length) this.logger.log(`recovered ${ids.length} pending investigation(s)`);
      ids.forEach((id) => this.enqueue(id));
    } catch (err) {
      this.logger.error(`investigation recovery failed: ${String(err)}`);
    }
  }

  async onApplicationShutdown() {
    this.stopping = true;
    // Let running investigations finish their DB writes; unstarted ones stay QUEUED.
    await this.queue.stop();
  }

  /** Called by alert ingestion when a new incident is created. Never throws. */
  async onIncidentCreated(incidentId: string) {
    if (!this.autoInvestigate) return;
    try {
      await this.request(incidentId, InvestigationTrigger.AUTO);
    } catch (err) {
      this.logger.error(`auto-investigation dispatch failed for ${incidentId}: ${String(err)}`);
    }
  }

  async request(incidentId: string, trigger: InvestigationTrigger) {
    const { investigation, created } = await this.repository.createIfNoneActive(incidentId, trigger);
    if (created) this.enqueue(investigation.id);
    return { investigation, created };
  }

  async findById(id: string) {
    const inv = await this.repository.findById(id);
    if (!inv) throw new NotFoundException('Investigation not found');
    return inv;
  }

  findByIncident(incidentId: string) {
    return this.repository.findByIncident(incidentId);
  }

  // -- runner ---------------------------------------------------------------

  private enqueue(id: string) {
    this.queue.enqueue(id, () => this.execute(id));
  }

  /** Exposed for tests: wait until the runner is idle. */
  async drain() {
    await this.queue.drain();
  }

  private async execute(id: string) {
    if (!(await this.repository.claim(id))) return; // someone else has it
    const inv = await this.repository.findById(id);
    if (!inv) return;

    const incident = await this.repository.loadIncidentForContext(inv.incidentId);
    if (!incident) {
      await this.repository.fail(id, inv.incidentId, 'incident not found');
      return;
    }

    await this.repository.markIncidentInvestigating(incident.id, id);

    try {
      const result = await this.runtime.investigate(incident.id, buildIncidentContext(incident));
      const rc = result.report.root_cause;
      await this.repository.complete(id, incident.id, {
        rcaStatus: result.report.status,
        rootCause: rc?.statement ?? null,
        category: rc?.category ?? null,
        confidence: rc?.confidence ?? null,
        report: result.report as unknown as Prisma.InputJsonValue,
        evidence: result.evidence as Prisma.InputJsonValue,
        validation: result.validation as unknown as Prisma.InputJsonValue,
        stats: result.stats as Prisma.InputJsonValue,
        summary: result.report.summary,
        synthetic: result.validation.evidence_is_synthetic,
      });
      await this.remediation.onInvestigationCompleted(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const retryable = err instanceof AgentRuntimeError ? err.retryable : false;
      if (retryable && inv.attempts < this.maxAttempts && !this.stopping) {
        this.logger.warn(`investigation ${id} attempt ${inv.attempts} failed, retrying: ${message}`);
        await this.repository.requeue(id, message);
        this.enqueue(id);
        return;
      }
      this.logger.error(`investigation ${id} failed: ${message}`);
      await this.repository.fail(id, incident.id, message);
    }
  }
}
