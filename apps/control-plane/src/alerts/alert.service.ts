
import { Injectable, BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

import {
  AlertStatus,
  Prisma,
} from '../generated/prisma/client';

import { AlertRepository, NormalizedAlert } from './alert.repository';
import { AlertmanagerWebhookDto } from './dto/alertmanager-webhook.dto';
import { InvestigationService } from '../investigations/investigation.service';

@Injectable()
export class AlertService {
  constructor(
    private readonly repository: AlertRepository,
    private readonly investigations: InvestigationService,
  ) {}

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private normalize(alert: any): NormalizedAlert {
    const labels = alert.labels ?? {};
    const annotations = alert.annotations ?? {};

    // Real Alertmanager puts alertname in labels; accept both shapes.
    const alertName = alert.alertname ?? labels.alertname ?? 'UnnamedAlert';

    const service =
      labels.service ?? labels.job ?? labels.app ?? 'unknown-service';

    const environment =
      labels.environment ?? labels.env ?? 'unknown';

    const namespace = labels.namespace ?? 'default';
    const cluster = labels.cluster ?? 'default';

    const severityMap: Record<string, NormalizedAlert['severity']> = {
      critical: 'CRITICAL',
      high: 'HIGH',
      warning: 'MEDIUM',
      medium: 'MEDIUM',
      info: 'LOW',
      low: 'LOW',
    };

    const severity =
      severityMap[(labels.severity ?? 'medium').toLowerCase()] ?? 'MEDIUM';

    const startsAt = new Date(alert.startsAt);

    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException('Invalid alert startsAt timestamp');
    }

    // Alertmanager sends the zero time (0001-01-01) for alerts that are still firing.
    const endsAt = alert.endsAt && !alert.endsAt.startsWith('0001-') ? new Date(alert.endsAt) : null;

    if (endsAt && Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('Invalid alert endsAt timestamp');
    }

    const groupingKey = this.hash(
      [service, environment, namespace, cluster].join('|'),
    );

    const dedupKey = this.hash(
      `${alert.fingerprint}|${startsAt.toISOString()}`,
    );

    return {
      fingerprint: alert.fingerprint,
      dedupKey,
      groupingKey,
      alertName,
      source: 'alertmanager',
      title: annotations.summary ?? alertName,
      description: annotations.description ?? annotations.summary ?? alertName,
      service,
      environment,
      severity,
      status:
        alert.status === 'resolved'
          ? AlertStatus.RESOLVED
          : AlertStatus.FIRING,
      startsAt,
      endsAt,
      payload: alert as Prisma.InputJsonValue,
    };
  }

  async ingestWebhook(dto: AlertmanagerWebhookDto) {
    if (!dto.alerts?.length) {
      throw new BadRequestException('Webhook contains no alerts');
    }

    const results = await Promise.all(
      dto.alerts.map((alert) =>
        this.repository.processAlert(this.normalize(alert)),
      ),
    );

    // Dispatch only after each alert's transaction has committed, so the
    // runner can never read an incident that doesn't exist yet.
    const newIncidentIds = [
      ...new Set(
        results
          .filter((r) => r.action === 'CREATED' && r.incidentId)
          .map((r) => r.incidentId as string),
      ),
    ];
    await Promise.all(newIncidentIds.map((id) => this.investigations.onIncidentCreated(id)));

    return {
      message: 'Webhook processed successfully',
      total: results.length,
      summary: {
        created: results.filter((r) => r.action === 'CREATED').length,
        associated: results.filter((r) => r.action === 'ASSOCIATED').length,
        duplicates: results.filter((r) => r.action === 'DUPLICATE').length,
        updated: results.filter((r) => r.action === 'UPDATED').length,
        ignored: results.filter((r) => r.action === 'IGNORED').length,
      },
      investigationsQueued: this.investigations.autoInvestigate ? newIncidentIds.length : 0,
      results,
    };
  }
}
