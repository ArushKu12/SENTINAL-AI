
import { Injectable } from '@nestjs/common';
import {
  Prisma,
  AlertStatus,
  IncidentStatus,
} from '../generated/prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { generateIncidentKey } from '../common/utils/incident-key.util';

export interface NormalizedAlert {
  fingerprint: string;
  dedupKey: string;
  groupingKey: string;
  alertName: string;
  source: string;
  title: string;
  description: string;
  service: string;
  environment: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: AlertStatus;
  startsAt: Date;
  endsAt: Date | null;
  payload: Prisma.InputJsonValue;
}

@Injectable()
export class AlertRepository {
  constructor(private readonly prisma: PrismaService) {}

  async processAlert(alert: NormalizedAlert) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize processing for the same incident group.
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${alert.groupingKey}))`,
      );

      const existingAlert = await tx.alert.findUnique({
        where: { dedupKey: alert.dedupKey },
      });

      // A resolved notification without a known firing occurrence
      // must not create a new incident.
      if (!existingAlert && alert.status === AlertStatus.RESOLVED) {
        return { action: 'IGNORED' };
      }

      if (existingAlert) {
        const statusChanged = existingAlert.status !== alert.status;

        await tx.alert.update({
          where: { id: existingAlert.id },
          data: {
            status: alert.status,
            endsAt: alert.endsAt,
            lastReceivedAt: new Date(),
            receivedCount: { increment: 1 },
            payload: alert.payload,
          },
        });

        if (statusChanged) {
          await tx.incidentEvent.create({
            data: {
              incidentId: existingAlert.incidentId,
              eventType: 'ALERT_STATUS_CHANGED',
              message: `${alert.alertName} changed to ${alert.status}`,
              metadata: {
                fingerprint: alert.fingerprint,
                status: alert.status,
              },
            },
          });
        }

        return {
          action: statusChanged ? 'UPDATED' : 'DUPLICATE',
          incidentId: existingAlert.incidentId,
          alertId: existingAlert.id,
        };
      }

      const activeStatuses: IncidentStatus[] = [
        IncidentStatus.OPEN,
        IncidentStatus.INVESTIGATING,
        IncidentStatus.REMEDIATING,
        IncidentStatus.VERIFYING,
      ];

      let incident = await tx.incident.findFirst({
        where: {
          groupingKey: alert.groupingKey,
          status: { in: activeStatuses },
        },
      });

      let action = 'ASSOCIATED';

      if (!incident) {
        incident = await tx.incident.create({
          data: {
            incidentKey: generateIncidentKey(),
            groupingKey: alert.groupingKey,
            title: alert.title,
            description: alert.description,
            service: alert.service,
            environment: alert.environment,
            severity: alert.severity,
          },
        });

        await tx.incidentEvent.create({
          data: {
            incidentId: incident.id,
            eventType: 'INCIDENT_CREATED',
            message: `Incident created from alert: ${alert.alertName}`,
            metadata: {
              source: alert.source,
              fingerprint: alert.fingerprint,
            },
          },
        });

        action = 'CREATED';
      }

      const savedAlert = await tx.alert.create({
        data: {
          fingerprint: alert.fingerprint,
          dedupKey: alert.dedupKey,
          source: alert.source,
          alertName: alert.alertName,
          status: alert.status,
          payload: alert.payload,
          startsAt: alert.startsAt,
          endsAt: alert.endsAt,
          incidentId: incident.id,
        },
      });

      await tx.incidentEvent.create({
        data: {
          incidentId: incident.id,
          eventType: 'ALERT_RECEIVED',
          message: `Alert received: ${alert.alertName}`,
          metadata: {
            fingerprint: alert.fingerprint,
            severity: alert.severity,
          },
        },
      });

      return {
        action,
        incidentId: incident.id,
        alertId: savedAlert.id,
        incidentKey: incident.incidentKey,
      };
    });
  }
}
