
import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { IncidentController } from './incident.controller';
import { IncidentService } from './incident.service';
import { IncidentRepository } from './incident.repository';
import { InvestigationModule } from '../investigations/investigation.module';
import { InvestigationController } from '../investigations/investigation.controller';

@Module({
  imports: [PrismaModule, InvestigationModule],
  controllers: [IncidentController, InvestigationController],
  providers: [IncidentService, IncidentRepository],
  exports: [IncidentService],
})
export class IncidentModule {}
