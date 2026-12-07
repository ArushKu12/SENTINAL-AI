import { Module } from '@nestjs/common';

import { AlertModule } from '../alerts/alert.module';
import { DemoController } from './demo.controller';

@Module({
  imports: [AlertModule],
  controllers: [DemoController],
})
export class DemoModule {}
