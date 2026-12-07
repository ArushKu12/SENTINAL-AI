
import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';

import { AlertService } from './alert.service';
import { AlertmanagerWebhookDto } from './dto/alertmanager-webhook.dto';

@Controller('alerts')
export class AlertController {
  constructor(private readonly service: AlertService) {}

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  ingestWebhook(@Body() dto: AlertmanagerWebhookDto) {
    return this.service.ingestWebhook(dto);
  }
}
