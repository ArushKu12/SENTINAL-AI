import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';

import { AlertModule } from './alerts/alert.module';
import { AuditModule } from './audit/audit.module';
import { ApiTokenGuard } from './auth/api-token.guard';
import { DemoModule } from './demo/demo.module';
import { HealthModule } from './health/health.module';
import { IncidentModule } from './incidents/incident.module';
import { OverviewModule } from './overview/overview.module';
import { PolicyModule } from './policies/policy.module';
import { PrismaModule } from './prisma/prisma.module';
import { RemediationModule } from './remediation/remediation.module';
import { RuntimeModule } from './runtime/runtime.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    RuntimeModule,
    AuditModule,
    HealthModule,
    IncidentModule,
    AlertModule,
    PolicyModule,
    RemediationModule,
    OverviewModule,
    DemoModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ApiTokenGuard }],
})
export class AppModule {}
