import { Module } from '@nestjs/common';

import { IncidentModule } from '../incidents/incident.module';
import { PolicyModule } from '../policies/policy.module';
import { PrismaModule } from '../prisma/prisma.module';
import { OverviewController } from './overview.controller';
import { SystemController } from './system.controller';

@Module({
  imports: [PrismaModule, PolicyModule, IncidentModule],
  controllers: [OverviewController, SystemController],
})
export class OverviewModule {}
