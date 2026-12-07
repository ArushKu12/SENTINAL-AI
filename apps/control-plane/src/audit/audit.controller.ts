import { Controller, Get, Query } from '@nestjs/common';

import { AuditService } from './audit.service';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query('incidentId') incidentId?: string, @Query('limit') limit = '100', @Query('cursor') cursor?: string) {
    return this.audit.list({ incidentId, limit: Math.min(Math.max(Number(limit) || 100, 1), 500), cursor });
  }
}
