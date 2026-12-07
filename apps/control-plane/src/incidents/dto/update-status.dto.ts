
import { IsEnum } from 'class-validator';
import { IncidentStatus } from '../../generated/prisma/client';

export class UpdateStatusDto {
  @IsEnum(IncidentStatus)
  status: IncidentStatus;
}
