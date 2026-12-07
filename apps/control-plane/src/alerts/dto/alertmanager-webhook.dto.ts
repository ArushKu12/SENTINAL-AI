
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

/**
 * Mirrors Alertmanager's webhook payload (version 4):
 * https://prometheus.io/docs/alerting/latest/configuration/#webhook_config
 *
 * The global ValidationPipe uses forbidNonWhitelisted, so every field real
 * Alertmanager sends must be declared here or the whole webhook is rejected.
 * `alertname` is not a top-level field in real payloads (it lives in labels);
 * it stays optional for hand-written test payloads.
 */
export class AlertmanagerAlertDto {
  @IsString()
  @IsIn(['firing', 'resolved'])
  status: string;

  @IsString()
  fingerprint: string;

  @IsOptional()
  @IsString()
  alertname?: string;

  @IsDateString()
  startsAt: string;

  @IsOptional()
  @IsString()
  endsAt?: string; // "0001-01-01T00:00:00Z" while firing

  @IsObject()
  labels: Record<string, string>;

  @IsOptional()
  @IsObject()
  annotations?: Record<string, string>;

  @IsOptional()
  @IsString()
  generatorURL?: string;
}

export class AlertmanagerWebhookDto {
  @IsOptional() @IsString() version?: string;
  @IsOptional() @IsString() groupKey?: string;
  @IsOptional() @IsInt() truncatedAlerts?: number;
  @IsOptional() @IsString() receiver?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsObject() groupLabels?: Record<string, string>;
  @IsOptional() @IsObject() commonLabels?: Record<string, string>;
  @IsOptional() @IsObject() commonAnnotations?: Record<string, string>;
  @IsOptional() @IsString() externalURL?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AlertmanagerAlertDto)
  alerts: AlertmanagerAlertDto[];
}
