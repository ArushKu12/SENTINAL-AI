
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Severity } from '../../generated/prisma/client';

export class CreateIncidentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @IsNotEmpty()
  service: string;

  @IsEnum(Severity)
  severity: Severity;

  @IsString()
  @IsNotEmpty()
  environment: string;
}
