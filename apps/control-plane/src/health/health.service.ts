import { Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { AgentRuntimeClient } from '../runtime/agent-runtime.client';

/**
 * Liveness = the process is up (restart me if this fails).
 * Readiness = my dependencies work (stop sending me traffic if this fails).
 * Mixing the two makes orchestrators restart healthy pods during a DB blip.
 */
@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runtime: AgentRuntimeClient,
  ) {}

  livenessCheck() {
    return { status: 'ok', service: 'sentinel-control-plane', timestamp: new Date().toISOString() };
  }

  async readinessCheck() {
    const [database, agentRuntime] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'connected', (e) => `error: ${String(e).slice(0, 120)}`),
      this.runtime.integrations().then(() => 'reachable', () => 'unreachable'),
    ]);
    return {
      // The runtime being down degrades automation but the API still serves.
      status: database === 'connected' ? 'ok' : 'error',
      dependencies: { database, agentRuntime },
      timestamp: new Date().toISOString(),
    };
  }

  async healthCheck() {
    return { ...this.livenessCheck(), ...(await this.readinessCheck()) };
  }
}
