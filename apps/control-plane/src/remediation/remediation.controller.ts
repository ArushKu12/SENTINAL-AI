import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';

import { ActionStatus } from '../generated/prisma/client';
import { RemediationService } from './remediation.service';

class DecisionDto {
  @IsOptional() @IsString() @MaxLength(80) actor?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

const who = (actor?: string) => `user:${actor?.trim() || 'operator'}`;

@Controller('actions')
export class RemediationController {
  constructor(private readonly remediation: RemediationService) {}

  @Get()
  list(@Query('status') status?: ActionStatus, @Query('incidentId') incidentId?: string, @Query('limit') limit?: string) {
    return this.remediation.list({ status, incidentId, limit: limit ? Number(limit) : undefined });
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.remediation.findById(id);
  }

  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.remediation.decide(id, true, who(dto.actor), dto.note);
  }

  @Post(':id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.remediation.decide(id, false, who(dto.actor), dto.note);
  }
}
