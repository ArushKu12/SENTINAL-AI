import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';

import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  healthCheck() {
    return this.healthService.healthCheck();
  }

  @Get('live')
  livenessCheck() {
    return this.healthService.livenessCheck();
  }

  @Get('ready')
  async readinessCheck() {
    const r = await this.healthService.readinessCheck();
    if (r.status !== 'ok') throw new ServiceUnavailableException(r);
    return r;
  }
}
