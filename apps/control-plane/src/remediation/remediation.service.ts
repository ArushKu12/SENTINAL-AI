import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditService } from '../audit/audit.service';
import { TaskQueue } from '../common/task-queue';
import {
  ActionStatus,
  IncidentStatus,
  PolicyDecision,
  Prisma,
  VerificationStatus,
} from '../generated/prisma/client';
import { transitionIncident } from '../incidents/incident-lifecycle';
import { PolicyService } from '../policies/policy.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentRuntimeClient, AgentRuntimeError, RcaReport } from '../runtime/agent-runtime.client';

const DECISION_TO_STATUS: Record<PolicyDecision, ActionStatus> = {
  AUTO_APPROVE: ActionStatus.APPROVED,
  REQUIRE_APPROVAL: ActionStatus.PENDING_APPROVAL,
  DENY: ActionStatus.REJECTED,
};

/**
 * The remediation loop, after an investigation finishes:
 *
 *   proposal -> policy -> (auto-approve | wait for a human | deny)
 *            -> execute via the runtime -> verify recovery (with retries)
 *            -> RESOLVED, or back to INVESTIGATING for a human
 *
 * Every step is a row-state transition done with compare-and-set updates, so
 * concurrent workers, double clicks and restarts cannot run a step twice.
 */
@Injectable()
export class RemediationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RemediationService.name);
  private readonly actions: TaskQueue;
  private readonly verifications: TaskQueue;
  private readonly maxActionAttempts: number;
  private readonly verificationDelayMs: number;
  private readonly verificationIntervalMs: number;
  private readonly verificationMaxAttempts: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly runtime: AgentRuntimeClient,
    private readonly policies: PolicyService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    const num = (key: string, fallback: number) => Number(config.get(key) ?? fallback);
    this.actions = new TaskQueue('actions', num('ACTION_CONCURRENCY', 2));
    this.verifications = new TaskQueue('verifications', 4);
    this.maxActionAttempts = num('ACTION_MAX_ATTEMPTS', 2);
    this.verificationDelayMs = num('VERIFICATION_DELAY_MS', 60_000);
    this.verificationIntervalMs = num('VERIFICATION_INTERVAL_MS', 30_000);
    this.verificationMaxAttempts = num('VERIFICATION_MAX_ATTEMPTS', 4);
  }

  // -- lifecycle --------------------------------------------------------------

  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.recover();
    } catch (err) {
      this.logger.error(`remediation recovery failed: ${String(err)}`);
    }
  }

  async onApplicationShutdown() {
    await Promise.all([this.actions.stop(), this.verifications.stop()]);
  }

  /**
   * Crash recovery. APPROVED actions and PENDING checks are simply re-queued.
   * An action found EXECUTING is NOT retried: we cannot know whether the change
   * happened, and repeating an infrastructure change blindly is worse than
   * asking a human. It is marked FAILED with an explicit reason.
   */
  private async recover() {
    const interrupted = await this.prisma.remediationAction.findMany({ where: { status: ActionStatus.EXECUTING } });
    for (const a of interrupted) {
      await this.finishFailed(a.id, a.incidentId, 'interrupted by a control-plane restart; outcome unknown, verify manually');
    }
    const approved = await this.prisma.remediationAction.findMany({ where: { status: ActionStatus.APPROVED }, select: { id: true } });
    approved.forEach((a) => this.enqueueAction(a.id));

    await this.prisma.verification.updateMany({
      where: { status: VerificationStatus.RUNNING },
      data: { status: VerificationStatus.PENDING },
    });
    const pending = await this.prisma.verification.findMany({ where: { status: VerificationStatus.PENDING } });
    pending.forEach((v) => this.enqueueVerification(v.id, Math.max(0, v.dueAt.getTime() - Date.now())));

    const total = interrupted.length + approved.length + pending.length;
    if (total) this.logger.log(`recovered ${approved.length} actions, ${pending.length} checks, failed ${interrupted.length} interrupted actions`);
  }

  private enqueueAction(id: string, delayMs = 0) {
    this.actions.enqueue(`action:${id}`, () => this.execute(id), delayMs);
  }

  private enqueueVerification(id: string, delayMs: number) {
    this.verifications.enqueue(`verify:${id}`, () => this.runVerification(id), delayMs);
  }

  // -- 1. proposals -> policy ------------------------------------------------

  /** Called by InvestigationService after a COMPLETED investigation is stored. Never throws. */
  async onInvestigationCompleted(investigationId: string) {
    try {
      await this.createProposals(investigationId);
    } catch (err) {
      this.logger.error(`creating proposals for ${investigationId} failed: ${String(err)}`);
    }
  }

  private async createProposals(investigationId: string) {
    const inv = await this.prisma.investigation.findUnique({ where: { id: investigationId }, include: { incident: true } });
    if (!inv?.report) return;
    const report = inv.report as unknown as RcaReport;
    const proposals = report.proposed_remediations ?? [];
    const mode = await this.policies.getAutonomyMode();
    const incident = inv.incident;

    if (mode === 'OFF' || proposals.length === 0) {
      await this.prisma.incidentEvent.create({
        data: {
          incidentId: incident.id,
          eventType: 'REMEDIATION_SKIPPED',
          message:
            mode === 'OFF'
              ? 'Autonomy is OFF: investigation only, no actions proposed'
              : 'No safe automated remediation was proposed; human follow-up needed',
          metadata: { investigationId, autonomyMode: mode },
        },
      });
      return;
    }

    const toRun: string[] = [];
    for (const [index, p] of proposals.entries()) {
      const confidence = report.root_cause?.confidence ?? null;
      let policy = await this.policies.evaluate({
        actionType: p.action,
        environment: incident.environment,
        severity: incident.severity,
        risk: p.risk,
        confidence,
      });
      // Only the best proposal may run automatically. Alternatives wait for a
      // human, so two automated changes never stack up on one incident.
      if (index > 0 && policy.decision === 'AUTO_APPROVE') {
        policy = { ...policy, decision: 'REQUIRE_APPROVAL', reason: `${policy.reason}; alternative proposal, held for approval` };
      }

      const action = await this.prisma.$transaction(async (tx) => {
        const status = DECISION_TO_STATUS[policy.decision];
        const created = await tx.remediationAction.create({
          data: {
            incidentId: incident.id,
            investigationId,
            actionType: p.action,
            targetService: p.target_service,
            targetNamespace: p.target_namespace,
            params: { replicas: p.replicas ?? null, pod: p.pod ?? null },
            rationale: p.rationale,
            expectedEffect: p.expected_effect,
            risk: p.risk,
            confidence,
            supportingEvidence: p.supporting_evidence,
            status,
            policyDecision: policy.decision,
            policyRuleId: policy.ruleId,
            policyReason: `${policy.reason} (autonomy ${policy.mode})`,
            ...(status !== ActionStatus.PENDING_APPROVAL ? { decidedBy: 'policy', decidedAt: new Date() } : {}),
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: incident.id,
            eventType: 'ACTION_PROPOSED',
            message: `Proposed ${p.action} on ${p.target_service}: ${
              policy.decision === 'AUTO_APPROVE' ? 'auto-approved' : policy.decision === 'DENY' ? 'denied by policy' : 'awaiting approval'
            }`,
            metadata: { actionId: created.id, decision: policy.decision, rule: policy.ruleId },
          },
        });
        await this.audit.record(
          {
            actor: 'policy',
            action: `action.${policy.decision.toLowerCase()}`,
            entityType: 'action',
            entityId: created.id,
            incidentId: incident.id,
            details: { actionType: p.action, target: p.target_service, reason: policy.reason, mode: policy.mode },
          },
          tx,
        );
        return created;
      });
      if (action.status === ActionStatus.APPROVED) toRun.push(action.id);
    }
    toRun.forEach((id) => this.enqueueAction(id));
  }

  // -- 2. human decisions ----------------------------------------------------

  async decide(id: string, approve: boolean, actor: string, note?: string) {
    const action = await this.prisma.remediationAction.findUnique({ where: { id } });
    if (!action) throw new NotFoundException('Action not found');
    if (action.status !== ActionStatus.PENDING_APPROVAL) {
      throw new ConflictException(`Action is ${action.status}, not awaiting approval`);
    }
    const next = approve ? ActionStatus.APPROVED : ActionStatus.REJECTED;
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.remediationAction.updateMany({
        where: { id, status: ActionStatus.PENDING_APPROVAL }, // compare-and-set: a double click is a no-op
        data: { status: next, decidedBy: actor, decidedAt: new Date(), decisionNote: note ?? null },
      });
      if (res.count === 0) throw new ConflictException('Action was decided concurrently');
      await tx.incidentEvent.create({
        data: {
          incidentId: action.incidentId,
          eventType: approve ? 'ACTION_APPROVED' : 'ACTION_REJECTED',
          message: `${action.actionType} on ${action.targetService} ${approve ? 'approved' : 'rejected'} by ${actor}${note ? `: ${note}` : ''}`,
          metadata: { actionId: id },
        },
      });
      await this.audit.record(
        { actor, action: approve ? 'action.approved' : 'action.rejected', entityType: 'action', entityId: id, incidentId: action.incidentId, details: { note: note ?? null } },
        tx,
      );
      return tx.remediationAction.findUnique({ where: { id } });
    });
    if (approve) this.enqueueAction(id);
    return updated;
  }

  // -- 3. execution ----------------------------------------------------------

  private async execute(id: string) {
    const claimed = await this.prisma.remediationAction.updateMany({
      where: { id, status: ActionStatus.APPROVED },
      data: { status: ActionStatus.EXECUTING, startedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) return; // someone else has it, or it was decided otherwise
    const action = (await this.prisma.remediationAction.findUnique({ where: { id } }))!;

    await this.prisma.$transaction(async (tx) => {
      await transitionIncident(
        tx,
        action.incidentId,
        [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING],
        IncidentStatus.REMEDIATING,
        `Executing ${action.actionType} on ${action.targetService}`,
        { actionId: id },
      );
      await tx.incidentEvent.create({
        data: { incidentId: action.incidentId, eventType: 'ACTION_EXECUTING', message: `Executing ${action.actionType} on ${action.targetService}`, metadata: { actionId: id } },
      });
    });

    const params = (action.params ?? {}) as { replicas?: number | null; pod?: string | null };
    try {
      const result = await this.runtime.executeAction({
        actionId: id,
        action: action.actionType,
        service: action.targetService,
        namespace: action.targetNamespace,
        replicas: params.replicas,
        pod: params.pod,
      });
      if (result.status === 'succeeded') {
        await this.finishSucceeded(id, action.incidentId, result as unknown as Prisma.InputJsonValue, result.message);
      } else {
        await this.finishFailed(id, action.incidentId, `${result.status}: ${result.message}`, result as unknown as Prisma.InputJsonValue);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const retryable = err instanceof AgentRuntimeError && err.retryable;
      if (retryable && action.attempts < this.maxActionAttempts) {
        // Safe to retry: the runtime dedupes on the action id, so if the first
        // call did execute, the retry returns the cached result instead of acting again.
        await this.prisma.remediationAction.update({ where: { id }, data: { status: ActionStatus.APPROVED, error: message } });
        this.enqueueAction(id, 5_000);
        return;
      }
      await this.finishFailed(id, action.incidentId, message);
    }
  }

  private async finishSucceeded(id: string, incidentId: string, result: Prisma.InputJsonValue, message: string) {
    const verification = await this.prisma.$transaction(async (tx) => {
      const action = await tx.remediationAction.update({
        where: { id },
        data: { status: ActionStatus.SUCCEEDED, result, error: null, completedAt: new Date() },
      });
      await tx.incidentEvent.create({ data: { incidentId, eventType: 'ACTION_SUCCEEDED', message, metadata: { actionId: id } } });
      await this.audit.record({ actor: 'system', action: 'action.executed', entityType: 'action', entityId: id, incidentId, details: { result } }, tx);
      await transitionIncident(tx, incidentId, [IncidentStatus.REMEDIATING], IncidentStatus.VERIFYING, 'Action succeeded; verifying recovery', { actionId: id });
      return tx.verification.create({
        data: { incidentId, actionId: action.id, dueAt: new Date(Date.now() + this.verificationDelayMs) },
      });
    });
    this.enqueueVerification(verification.id, this.verificationDelayMs);
  }

  private async finishFailed(id: string, incidentId: string, error: string, result?: Prisma.InputJsonValue) {
    await this.prisma.$transaction(async (tx) => {
      await tx.remediationAction.update({
        where: { id },
        data: { status: ActionStatus.FAILED, error, result: result ?? undefined, completedAt: new Date() },
      });
      await tx.incidentEvent.create({ data: { incidentId, eventType: 'ACTION_FAILED', message: `Action failed: ${error}`.slice(0, 1000), metadata: { actionId: id } } });
      await this.audit.record({ actor: 'system', action: 'action.failed', entityType: 'action', entityId: id, incidentId, details: { error } }, tx);
      await transitionIncident(tx, incidentId, [IncidentStatus.REMEDIATING], IncidentStatus.INVESTIGATING, 'Action failed; back to investigation', { actionId: id });
    });
  }

  // -- 4. verification -------------------------------------------------------

  private async runVerification(id: string) {
    const claimed = await this.prisma.verification.updateMany({
      where: { id, status: VerificationStatus.PENDING },
      data: { status: VerificationStatus.RUNNING, startedAt: new Date() },
    });
    if (claimed.count === 0) return;
    const v = (await this.prisma.verification.findUnique({ where: { id }, include: { action: true, incident: true } }))!;
    const service = v.action?.targetService ?? v.incident.service;
    const namespace = v.action?.targetNamespace ?? 'default';

    let status: VerificationStatus;
    let summary: string;
    let evidence: Prisma.InputJsonValue | undefined;
    try {
      const res = await this.runtime.verify(v.incidentId, service, namespace);
      status =
        res.status === 'recovered'
          ? VerificationStatus.RECOVERED
          : res.status === 'not_recovered'
            ? VerificationStatus.NOT_RECOVERED
            : VerificationStatus.INCONCLUSIVE;
      summary = res.summary;
      evidence = res.evidence as Prisma.InputJsonValue;
    } catch (err) {
      status = VerificationStatus.FAILED;
      summary = `verification call failed: ${err instanceof Error ? err.message : String(err)}`;
    }

    const retry = status !== VerificationStatus.RECOVERED && v.attempt < this.verificationMaxAttempts;
    const next = await this.prisma.$transaction(async (tx) => {
      await tx.verification.update({ where: { id }, data: { status, summary, evidence, completedAt: new Date() } });
      const label = `Verification ${v.attempt}/${this.verificationMaxAttempts}`;
      if (status === VerificationStatus.RECOVERED) {
        await tx.incidentEvent.create({ data: { incidentId: v.incidentId, eventType: 'VERIFICATION_PASSED', message: `${label}: ${summary}`, metadata: { verificationId: id } } });
        await transitionIncident(tx, v.incidentId, [IncidentStatus.VERIFYING], IncidentStatus.RESOLVED, 'Recovery verified; incident resolved automatically', { verificationId: id });
        await this.audit.record({ actor: 'system', action: 'incident.auto_resolved', entityType: 'incident', entityId: v.incidentId, incidentId: v.incidentId, details: { verificationId: id } }, tx);
        return null;
      }
      await tx.incidentEvent.create({ data: { incidentId: v.incidentId, eventType: 'VERIFICATION_FAILED', message: `${label}: ${summary}`.slice(0, 1000), metadata: { verificationId: id, status } } });
      if (retry) {
        return tx.verification.create({
          data: { incidentId: v.incidentId, actionId: v.actionId, attempt: v.attempt + 1, dueAt: new Date(Date.now() + this.verificationIntervalMs) },
        });
      }
      await transitionIncident(tx, v.incidentId, [IncidentStatus.VERIFYING], IncidentStatus.INVESTIGATING, `Recovery not confirmed after ${v.attempt} checks; needs human attention`, { verificationId: id });
      await this.audit.record({ actor: 'system', action: 'incident.verification_exhausted', entityType: 'incident', entityId: v.incidentId, incidentId: v.incidentId }, tx);
      return null;
    });
    if (next) this.enqueueVerification(next.id, this.verificationIntervalMs);
  }

  // -- reads -----------------------------------------------------------------

  list(params: { status?: ActionStatus; incidentId?: string; limit?: number }) {
    if (params.status && !Object.values(ActionStatus).includes(params.status)) throw new BadRequestException('invalid status');
    return this.prisma.remediationAction.findMany({
      where: { status: params.status, incidentId: params.incidentId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(params.limit ?? 100, 500),
      include: { incident: { select: { id: true, incidentKey: true, title: true, service: true, environment: true, severity: true, status: true } } },
    });
  }

  async findById(id: string) {
    const a = await this.prisma.remediationAction.findUnique({ where: { id }, include: { verifications: { orderBy: { createdAt: 'asc' } } } });
    if (!a) throw new NotFoundException('Action not found');
    return a;
  }

  /** Test hook. */
  async drain() {
    await Promise.all([this.actions.drain(), this.verifications.drain()]);
  }
}
