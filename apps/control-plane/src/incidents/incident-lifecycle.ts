import { IncidentStatus, Prisma } from '../generated/prisma/client';

/**
 * Conditional incident transition used by automation.
 *
 * Automation only moves an incident if it is still in one of the states the
 * automation expects (`from`). If a human already moved it, the update matches
 * zero rows and nothing happens: people always win over the robot.
 */
export async function transitionIncident(
  tx: Prisma.TransactionClient,
  incidentId: string,
  from: IncidentStatus[],
  to: IncidentStatus,
  message: string,
  metadata: Prisma.InputJsonObject = {},
): Promise<boolean> {
  const current = await tx.incident.findUnique({ where: { id: incidentId }, select: { status: true } });
  if (!current || !from.includes(current.status)) return false;

  const res = await tx.incident.updateMany({
    where: { id: incidentId, status: current.status },
    data: {
      status: to,
      resolvedAt: to === IncidentStatus.RESOLVED ? new Date() : to === IncidentStatus.INVESTIGATING ? null : undefined,
    },
  });
  if (res.count === 0) return false;

  await tx.incidentEvent.create({
    data: {
      incidentId,
      eventType: 'STATUS_CHANGED',
      message,
      metadata: { previousStatus: current.status, newStatus: to, automated: true, ...metadata },
    },
  });
  return true;
}
