import { Controller, Get } from '@nestjs/common';

import { ActionStatus, IncidentStatus, InvestigationStatus, Prisma } from '../generated/prisma/client';
import { IncidentService } from '../incidents/incident.service';
import { PolicyService } from '../policies/policy.service';
import { PrismaService } from '../prisma/prisma.service';

const DAY = 86_400_000;

/** One call that feeds the dashboard's home page. */
@Controller('overview')
export class OverviewController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policies: PolicyService,
    private readonly incidents: IncidentService,
  ) {}

  @Get()
  async overview() {
    const since30 = new Date(Date.now() - 30 * DAY);
    const since14 = new Date(Date.now() - 14 * DAY);

    const [byStatus, pendingApprovals, resolved, autoResolved, investigations, recent, daily, mode, needsYou] = await Promise.all([
      this.prisma.incident.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.remediationAction.count({ where: { status: ActionStatus.PENDING_APPROVAL } }),
      this.prisma.incident.findMany({
        where: { status: IncidentStatus.RESOLVED, resolvedAt: { gte: since30 } },
        select: { startedAt: true, resolvedAt: true },
      }),
      this.prisma.auditLog.count({ where: { action: 'incident.auto_resolved', createdAt: { gte: since30 } } }),
      this.prisma.investigation.findMany({
        where: { status: InvestigationStatus.COMPLETED, completedAt: { gte: since30 } },
        select: { confidence: true, startedAt: true, completedAt: true },
      }),
      this.prisma.incidentEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { incident: { select: { id: true, incidentKey: true, title: true, service: true } } },
      }),
      this.prisma.$queryRaw<{ day: Date; count: bigint }[]>(
        Prisma.sql`SELECT date_trunc('day', "startedAt") AS day, count(*) AS count FROM "Incident" WHERE "startedAt" >= ${since14} GROUP BY 1 ORDER BY 1`,
      ),
      this.policies.getAutonomyMode(),
      this.incidents.listAttention(),
    ]);

    const counts = Object.fromEntries(Object.values(IncidentStatus).map((s) => [s, 0])) as Record<IncidentStatus, number>;
    byStatus.forEach((r) => (counts[r.status] = r._count._all));
    const active = counts.OPEN + counts.INVESTIGATING + counts.REMEDIATING + counts.VERIFYING;

    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const mttrMs = avg(resolved.map((r) => r.resolvedAt!.getTime() - r.startedAt.getTime()));
    const invMs = avg(investigations.filter((i) => i.startedAt && i.completedAt).map((i) => i.completedAt!.getTime() - i.startedAt!.getTime()));
    const conf = avg(investigations.filter((i) => i.confidence != null).map((i) => i.confidence!));

    const perDay = new Map(daily.map((d) => [new Date(d.day).toISOString().slice(0, 10), Number(d.count)]));
    const trend = Array.from({ length: 14 }, (_, i) => {
      const day = new Date(Date.now() - (13 - i) * DAY).toISOString().slice(0, 10);
      return { day, incidents: perDay.get(day) ?? 0 };
    });

    return {
      autonomyMode: mode,
      incidents: { byStatus: counts, active },
      pendingApprovals,
      needsYou: needsYou.length,
      last30d: {
        resolved: resolved.length,
        autoResolved,
        mttrSeconds: mttrMs == null ? null : Math.round(mttrMs / 1000),
        investigations: investigations.length,
        avgInvestigationSeconds: invMs == null ? null : Math.round(invMs / 1000),
        avgConfidence: conf,
      },
      trend,
      recentActivity: recent,
    };
  }
}
