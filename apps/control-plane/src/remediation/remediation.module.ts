import { Module } from '@nestjs/common';

import { PolicyModule } from '../policies/policy.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RemediationController } from './remediation.controller';
import { RemediationService } from './remediation.service';

@Module({
  imports: [PrismaModule, PolicyModule],
  controllers: [RemediationController],
  providers: [RemediationService],
  exports: [RemediationService],
})
export class RemediationModule {}
