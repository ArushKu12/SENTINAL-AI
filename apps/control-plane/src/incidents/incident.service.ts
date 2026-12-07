
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { randomUUID } from 'node:crypto';

import {
  IncidentStatus,
  Prisma,
} from '../generated/prisma/client';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { attentionFor } from './attention';
import { IncidentRepository } from './incident.repository';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { QueryIncidentDto } from './dto/query-incident.dto';
import { generateIncidentKey } from '../common/utils/incident-key.util';
import { InvestigationService } from '../investigations/investigation.service';

@Injectable()
export class IncidentService {
  constructor(
    private readonly repository: IncidentRepository,
    private readonly investigations: InvestigationService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateIncidentDto) {
    const incident = await this.repository.create({
      ...dto,
      incidentKey: generateIncidentKey(),
      groupingKey: `manual:${randomUUID()}`,
    });
    await this.investigations.onIncidentCreated(incident.id);
    return incident;
  }

  async findAll(query: QueryIncidentDto) {
    const { page, limit, search, ...filters } = query;


    const where: Prisma.IncidentWhereInput = {
      ...filters,
      ...(search && {
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { service: { contains: search, mode: 'insensitive' } },
          { incidentKey: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await this.repository.findAll(
      where,
      (page - 1) * limit,
      limit,
    );

    return {
      data,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string) {
    const incident = await this.repository.findById(id);

    if (!incident) {
      throw new NotFoundException('Incident not found');
    }

    return { ...incident, attention: attentionFor(incident) };
  }

  /** Open incidents that are waiting on a person, with the reason. */
  async listAttention() {
    const rows = await this.repository.findActiveForAttention();
    return rows
      .map(({ actions, investigations, incidentEvents, ...incident }) => ({
        incident,
        attention: attentionFor({ status: incident.status, actions, investigations, incidentEvents }),
      }))
      .filter((r) => r.attention !== null);
  }

  /**
   * A person closes the incident (for example after fixing it by hand).
   * Works from any open state. Fixes still waiting for approval are rejected
   * so nothing runs against an incident that is already closed.
   */
  async resolveManually(id: string, actor: string, note?: string) {
    const incident = await this.findById(id);
    if (incident.status === IncidentStatus.RESOLVED) {
      throw new ConflictException('Incident is already resolved');
    }
    const message = `Marked resolved by ${actor}${note ? `: ${note}` : ''}`;
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.incident.updateMany({
        where: { id, status: incident.status }, // compare-and-set
        data: { status: IncidentStatus.RESOLVED, resolvedAt: new Date() },
      });
      if (res.count === 0) throw new ConflictException('Incident changed concurrently; reload and retry');
      const dropped = await tx.remediationAction.updateMany({
        where: { incidentId: id, status: 'PENDING_APPROVAL' },
        data: { status: 'REJECTED', decidedBy: actor, decidedAt: new Date(), decisionNote: 'incident resolved manually' },
      });
      await tx.incidentEvent.create({
        data: {
          incidentId: id,
          eventType: 'STATUS_CHANGED',
          message,
          metadata: { previousStatus: incident.status, newStatus: IncidentStatus.RESOLVED, manual: true, rejectedPendingActions: dropped.count },
        },
      });
      await this.audit.record(
        { actor, action: 'incident.resolved_manually', entityType: 'incident', entityId: id, incidentId: id, details: { note: note ?? null, previousStatus: incident.status } },
        tx,
      );
    });
    return this.findById(id);
  }

  async update(id: string, dto: UpdateIncidentDto) {
    await this.findById(id);

    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('No update fields provided');
    }

    return this.repository.update(id, dto);
  }

  async updateStatus(id: string, dto: UpdateStatusDto) {
    const incident = await this.findById(id);

    const transitions: Record<IncidentStatus, IncidentStatus[]> = {
      OPEN: ['INVESTIGATING', 'FAILED'],
      INVESTIGATING: ['REMEDIATING', 'VERIFYING', 'RESOLVED', 'FAILED'],
      REMEDIATING: ['VERIFYING', 'INVESTIGATING', 'FAILED'],
      VERIFYING: ['RESOLVED', 'INVESTIGATING', 'FAILED'],
      RESOLVED: [],
      FAILED: ['INVESTIGATING'],
    };

    if (!transitions[incident.status].includes(dto.status)) {
      throw new BadRequestException(
        `Invalid status transition: ${incident.status} -> ${dto.status}`,
      );
    }

    const updated = await this.repository.updateStatus(
      id,
      incident.status,
      dto.status,
      `Incident status changed from ${incident.status} to ${dto.status}`,
    );

    if (!updated) {
      throw new ConflictException(
        'Incident status changed concurrently. Fetch the latest status and retry.',
      );
    }

    return updated;
  }
}
