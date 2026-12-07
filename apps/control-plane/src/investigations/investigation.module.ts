import { Module } from '@nestjs/common';

import { PrismaModule } from '../prisma/prisma.module';
import { RemediationModule } from '../remediation/remediation.module';
import { InvestigationRepository } from './investigation.repository';
import { InvestigationService } from './investigation.service';

@Module({
  imports: [PrismaModule, RemediationModule],
  providers: [InvestigationService, InvestigationRepository],
  exports: [InvestigationService],
})
export class InvestigationModule {}
