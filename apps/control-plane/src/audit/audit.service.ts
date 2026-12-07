import { Injectable, Logger } from '@nestjs/common';

import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  actor: string; // "system", "agent", "policy", or "user:<name>"
  action: string; // e.g. "action.approved", "policy.updated"
  entityType: string;
  entityId?: string | null;
  incidentId?: string | null;
  details?: Prisma.InputJsonValue;
}

type Tx = Prisma.TransactionClient;

/**
 * Append-only audit trail. Write it inside the same transaction as the change
 * it describes (pass `tx`), so the log can never disagree with the data.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, tx?: Tx) {
    const client = tx ?? this.prisma;
    await client.auditLog.create({ data: { ...entry, details: entry.details ?? undefined } });
    this.logger.log(`${entry.actor} ${entry.action} ${entry.entityType}${entry.entityId ? `:${entry.entityId}` : ''}`);
  }

  list(params: { incidentId?: string; limit: number; cursor?: string }) {
    return this.prisma.auditLog.findMany({
      where: params.incidentId ? { incidentId: params.incidentId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: params.limit,
      ...(params.cursor ? { skip: 1, cursor: { id: params.cursor } } : {}),
    });
  }
}
