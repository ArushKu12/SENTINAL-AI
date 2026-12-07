import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';

import { ActorDto, CreatePolicyRuleDto, SetAutonomyDto, UpdatePolicyRuleDto } from './policy.dto';
import { PolicyService } from './policy.service';

const who = (actor?: string) => `user:${actor?.trim() || 'operator'}`;

@Controller('policies')
export class PolicyController {
  constructor(private readonly policies: PolicyService) {}

  @Get()
  async list() {
    const [rules, mode] = await Promise.all([this.policies.listRules(), this.policies.getAutonomyMode()]);
    return { autonomyMode: mode, rules };
  }

  @Put('autonomy')
  setAutonomy(@Body() dto: SetAutonomyDto) {
    return this.policies.setAutonomyMode(dto.mode, who(dto.actor));
  }

  @Post('rules')
  create(@Body() dto: CreatePolicyRuleDto, @Query() q: ActorDto) {
    return this.policies.createRule(dto, who(q.actor));
  }

  @Patch('rules/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePolicyRuleDto, @Query() q: ActorDto) {
    return this.policies.updateRule(id, dto, who(q.actor));
  }

  @Delete('rules/:id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Query() q: ActorDto) {
    return this.policies.deleteRule(id, who(q.actor));
  }
}
