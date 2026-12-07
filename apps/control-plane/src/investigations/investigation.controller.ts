import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';

import { InvestigationTrigger } from '../generated/prisma/client';
import { IncidentService } from '../incidents/incident.service';
import { InvestigationService } from './investigation.service';

@Controller()
export class InvestigationController {
  constructor(
    private readonly investigations: InvestigationService,
    private readonly incidents: IncidentService,
  ) {}

  /** Manually (re)run an investigation. Returns the active one if already running. */
  @Post('incidents/:id/investigations')
  @HttpCode(HttpStatus.ACCEPTED)
  async start(@Param('id', ParseUUIDPipe) incidentId: string) {
    await this.incidents.findById(incidentId); // 404 if missing
    const { investigation, created } = await this.investigations.request(
      incidentId,
      InvestigationTrigger.MANUAL,
    );
    return { created, investigation };
  }

  @Get('incidents/:id/investigations')
  async list(@Param('id', ParseUUIDPipe) incidentId: string) {
    return this.investigations.findByIncident(incidentId);
  }

  @Get('investigations/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.investigations.findById(id);
  }
}
