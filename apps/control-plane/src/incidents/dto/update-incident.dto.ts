
import { IsOptional, IsString, IsEnum, IsNotEmpty, MaxLength } from 'class-validator';
import { Severity } from '../../generated/prisma/client';

export class UpdateIncidentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  service?: string;

  @IsOptional()
  @IsEnum(Severity)
  severity?: Severity;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  environment?: string;
}
