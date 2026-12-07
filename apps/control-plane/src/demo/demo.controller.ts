import { Body, Controller, ForbiddenException, Get, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsOptional } from 'class-validator';
import { randomUUID } from 'node:crypto';

import { AlertService } from '../alerts/alert.service';

const SCENARIOS = {
  'db-pool-exhaustion': {
    alertname: 'HighErrorRate',
    labels: { service: 'payments-api', namespace: 'demo', environment: 'demo', severity: 'critical' },
    annotations: {
      summary: 'payments-api 5xx error rate above 5%',
      description: 'More than 5% of requests to payments-api returned 5xx over the last minute.',
    },
  },
  'latency-spike': {
    alertname: 'HighLatencyP95',
    labels: { service: 'checkout-api', namespace: 'demo', environment: 'demo', severity: 'warning' },
    annotations: {
      summary: 'checkout-api p95 latency above 1s',
      description: 'p95 latency for checkout-api has exceeded 1 second for 5 minutes.',
    },
  },
  'crash-loop': {
    alertname: 'PodCrashLooping',
    labels: { service: 'inventory-worker', namespace: 'demo', environment: 'demo', severity: 'high' },
    annotations: {
      summary: 'inventory-worker containers are restarting',
      description: 'inventory-worker restarted more than 3 times in 15 minutes.',
    },
  },
} as const;

type Scenario = keyof typeof SCENARIOS;

class SimulateDto {
  @IsOptional() @IsIn(Object.keys(SCENARIOS)) scenario?: Scenario;
}

/**
 * Fires a realistic Alertmanager alert through the real ingestion path.
 * Only enabled with DEMO_MODE=true: a production install should never let
 * an HTTP call fabricate incidents.
 */
@Controller('demo')
export class DemoController {
  private readonly enabled: boolean;

  constructor(
    private readonly alerts: AlertService,
    config: ConfigService,
  ) {
    this.enabled = String(config.get('DEMO_MODE') ?? 'false') === 'true';
  }

  @Get('scenarios')
  scenarios() {
    return {
      enabled: this.enabled,
      scenarios: Object.entries(SCENARIOS).map(([id, s]) => ({ id, ...s })),
    };
  }

  @Post('incidents')
  simulate(@Body() dto: SimulateDto) {
    if (!this.enabled) throw new ForbiddenException('Demo mode is disabled (set DEMO_MODE=true)');
    const s = SCENARIOS[dto.scenario ?? 'db-pool-exhaustion'];
    return this.alerts.ingestWebhook({
      receiver: 'sentinel-demo',
      status: 'firing',
      alerts: [
        {
          status: 'firing',
          fingerprint: randomUUID().replace(/-/g, '').slice(0, 16),
          alertname: s.alertname,
          startsAt: new Date().toISOString(),
          labels: { alertname: s.alertname, ...s.labels },
          annotations: { ...s.annotations },
        },
      ],
    });
  }
}
