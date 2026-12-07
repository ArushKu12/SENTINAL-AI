import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma 7 requires a driver adapter. Neon's serverless driver for Neon URLs,
 * the standard `pg` driver for any other Postgres (Docker, RDS, Cloud SQL...).
 * Override with DATABASE_DRIVER=neon|pg.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy, OnModuleInit {
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService: ConfigService) {
    const connectionString = configService.getOrThrow<string>('DATABASE_URL');
    const driver = configService.get<string>('DATABASE_DRIVER') ?? (connectionString.includes('neon.tech') ? 'neon' : 'pg');
    const adapter = driver === 'neon' ? new PrismaNeon({ connectionString }) : new PrismaPg({ connectionString });
    super({ adapter });
    this.logger.log(`using ${driver} database driver`);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
