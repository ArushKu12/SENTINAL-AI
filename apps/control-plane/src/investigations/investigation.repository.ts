import { Injectable } from '@nestjs/common';

import {
  IncidentStatus,
  InvestigationStatus,
  InvestigationTrigger,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const ACTIVE: InvestigationStatus[] = [InvestigationStatus.QUEUED, InvestigationStatus.RUNNING];

@Injectable()
export class InvestigationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create a QUEUED investigation unless one is already active for the incident.
   * The advisory lock serializes concurrent requests for the same incident
   * (same pattern as alert grouping), so two webhooks can't start two runs.
   */
  async createIfNoneActive(incidentId: string, trigger: InvestigationTrigger) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${'investigation:' + incidentId}))`,
      );

      const active = await tx.investigation.findFirst({
        where: { incidentId, status: { in: ACTIVE } },
      });
      if (active) return { investigation: active, created: false };

      const investigation = await tx.investigation.create({
        data: { incidentId, trigger },
      });
      await tx.incidentEvent.create({
        data: {
          incidentId,
          eventType: 'INVESTIGATION_QUEUED',
          message: `AI investigation queued (${trigger.toLowerCase()})`,
          metadata: { investigationId: investigation.id },
        },
      });
      return { investigation, created: true };
    });
  }

  /** Atomic claim: only one worker can move a row from QUEUED to RUNNING. */
  async claim(id: string): Promise<boolean> {
    const res = await this.prisma.investigation.updateMany({
      where: { id, status: InvestigationStatus.QUEUED },
      data: {
        status: InvestigationStatus.RUNNING,
        startedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
    return res.count === 1;
  }

  findById(id: string) {
    return this.prisma.investigation.findUnique({ where: { id } });
  }

  findByIncident(incidentId: string) {
    return this.prisma.investigation.findMany({
      where: { incidentId },
      orderBy: { createdAt: 'desc' },
    });
  }

  loadIncidentForContext(incidentId: string) {
    return this.prisma.incident.findUnique({
      where: { id: incidentId },
      include: {
        alerts: { orderBy: { receivedAt: 'desc' }, take: 10 },
        incidentEvents: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
  }

  /** OPEN -> INVESTIGATING, only if still OPEN (never overrides a human's change). */
  async markIncidentInvestigating(incidentId: string, investigationId: string) {
    return this.prisma.$transaction(async (tx) => {
      const res = await tx.incident.updateMany({
        where: { id: incidentId, status: IncidentStatus.OPEN },
        data: { status: IncidentStatus.INVESTIGATING },
      });
      if (res.count === 0) return false;
      await tx.incidentEvent.create({
        data: {
          incidentId,
          eventType: 'STATUS_CHANGED',
          message: 'Incident status changed from OPEN to INVESTIGATING (AI investigation started)',
          metadata: { previousStatus: 'OPEN', newStatus: 'INVESTIGATING', investigationId },
        },
      });
      return true;
    });
  }

  async complete(
    id: string,
    incidentId: string,
    data: {
      rcaStatus: string;
      rootCause: string | null;
      category: string | null;
      confidence: number | null;
      report: Prisma.InputJsonValue;
      evidence: Prisma.InputJsonValue;
      validation: Prisma.InputJsonValue;
      stats: Prisma.InputJsonValue;
      summary: string;
      synthetic: boolean;
    },
  ) {
    const { summary, synthetic, ...fields } = data;
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.investigation.update({
        where: { id },
        data: { ...fields, status: InvestigationStatus.COMPLETED, completedAt: new Date(), error: null },
      });
      await tx.incidentEvent.create({
        data: {
          incidentId,
          eventType: 'INVESTIGATION_COMPLETED',
          message: `AI investigation ${data.rcaStatus}: ${data.rootCause ?? summary}`.slice(0, 1000),
          metadata: {
            investigationId: id,
            rcaStatus: data.rcaStatus,
            category: data.category,
            confidence: data.confidence,
            synthetic,
          },
        },
      });
      return inv;
    });
  }

  async requeue(id: string, error: string) {
    return this.prisma.investigation.update({
      where: { id },
      data: { status: InvestigationStatus.QUEUED, error },
    });
  }

  async fail(id: string, incidentId: string, error: string) {
    return this.prisma.$transaction(async (tx) => {
      const inv = await tx.investigation.update({
        where: { id },
        data: { status: InvestigationStatus.FAILED, completedAt: new Date(), error },
      });
      await tx.incidentEvent.create({
        data: {
          incidentId,
          eventType: 'INVESTIGATION_FAILED',
          message: `AI investigation failed: ${error}`.slice(0, 1000),
          metadata: { investigationId: id },
        },
      });
      return inv;
    });
  }

  /**
   * After a crash, RUNNING rows are orphans (no process owns them). Put them
   * back in the queue, then return every QUEUED id so the runner picks them up.
   */
  async recoverPending(staleBefore: Date): Promise<string[]> {
    await this.prisma.investigation.updateMany({
      where: { status: InvestigationStatus.RUNNING, startedAt: { lt: staleBefore } },
      data: { status: InvestigationStatus.QUEUED, error: 'recovered after restart' },
    });
    const rows = await this.prisma.investigation.findMany({
      where: { status: InvestigationStatus.QUEUED },
      orderBy: { queuedAt: 'asc' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}
