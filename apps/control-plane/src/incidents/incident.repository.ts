
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, IncidentStatus } from '../generated/prisma/client';

@Injectable()
export class IncidentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: {
    incidentKey: string;
    title: string;
    description?: string;
    service: string;
    severity: Prisma.IncidentCreateInput['severity'];
    environment: string;
    groupingKey : string
  }) {
    return this.prisma.$transaction(async (tx) => {
      const incident = await tx.incident.create({
        data,
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: incident.id,
          eventType: 'INCIDENT_CREATED',
          message: `Incident ${incident.incidentKey} created`,
        },
      });

      return incident;
    });
  }

  async findAll(
    where: Prisma.IncidentWhereInput,
    skip: number,
    take: number,
  ) {
    return this.prisma.$transaction([
      this.prisma.incident.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: { alerts: true, incidentEvents: true, actions: true },
          },
        },
      }),
      this.prisma.incident.count({ where }),
    ]);
  }

  async findById(id: string) {
    return this.prisma.incident.findUnique({
      where: { id },
      include: {
        alerts: {
          orderBy: { receivedAt: 'desc' },
        },
        incidentEvents: {
          orderBy: { createdAt: 'desc' },
        },
        // Headline fields only; full report/evidence via GET /investigations/:id
        investigations: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          omit: { report: true, evidence: true, validation: true, stats: true },
        },
        actions: { orderBy: { createdAt: 'asc' } },
        verifications: { orderBy: { createdAt: 'asc' } },
      },
    });
  }

  /** Open incidents with just enough state for attentionFor(). */
  findActiveForAttention() {
    return this.prisma.incident.findMany({
      where: { status: { in: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING] } },
      orderBy: { startedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        incidentKey: true,
        title: true,
        service: true,
        environment: true,
        severity: true,
        status: true,
        startedAt: true,
        actions: { select: { status: true } },
        investigations: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } },
        incidentEvents: { orderBy: { createdAt: 'desc' }, take: 15, select: { eventType: true } },
      },
    });
  }

  async update(id: string, data: Prisma.IncidentUpdateInput) {
    return this.prisma.incident.update({
      where: { id },
      data,
    });
  }

  
  async updateStatus(
    id: string,
    expectedStatus: IncidentStatus,
    newStatus: IncidentStatus,
    message: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.incident.updateMany({
        where: {
          id,
          status: expectedStatus,
        },
        data: {
          status: newStatus,
          resolvedAt:
            newStatus === IncidentStatus.RESOLVED
              ? new Date()
              : null,
        },
      });

      if (result.count === 0) {
        return null;
      }

      await tx.incidentEvent.create({
        data: {
          incidentId: id,
          eventType: 'STATUS_CHANGED',
          message,
          metadata: {
            previousStatus: expectedStatus,
            newStatus,
          },
        },
      });

      return tx.incident.findUnique({
        where: { id },
      });
    });
  } 
}
