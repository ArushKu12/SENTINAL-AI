import { IsOptional, IsString, MaxLength } from 'class-validator';

import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
} from '@nestjs/common';

import { IncidentService } from './incident.service';

import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentDto } from './dto/update-incident.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { QueryIncidentDto } from './dto/query-incident.dto';

class ResolveIncidentDto {
  @IsOptional() @IsString() @MaxLength(80) actor?: string;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

@Controller('incidents')
export class IncidentController {
  constructor(private readonly service: IncidentService) {}

  @Post()
  create(@Body() dto: CreateIncidentDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll(@Query() query: QueryIncidentDto) {
    return this.service.findAll(query);
  }

  /** Must stay above ':id' so "attention" is not parsed as an id. */
  @Get('attention')
  attention() {
    return this.service.listAttention();
  }

  @Post(':id/resolve')
  resolve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ResolveIncidentDto) {
    return this.service.resolveManually(id, `user:${dto.actor?.trim() || 'operator'}`, dto.note);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.findById(id);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatusDto,
  ) {
    return this.service.updateStatus(id, dto);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentDto,
  ) {
    return this.service.update(id, dto);
  }
}
