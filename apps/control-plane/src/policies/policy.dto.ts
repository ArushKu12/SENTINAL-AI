import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

import { PolicyDecision } from '../generated/prisma/client';
import { AUTONOMY_MODES, type AutonomyMode } from './policy-engine';

const ACTIONS = ['restart_workload', 'scale_workload', 'rollback_workload', 'delete_pod'];

export class CreatePolicyRuleDto {
  @IsString() @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) priority?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsIn(ACTIONS, { each: true }) actionTypes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) environments?: string[];
  @IsOptional() @IsArray() @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], { each: true }) severities?: string[];
  @IsOptional() @IsIn(['low', 'medium', 'high']) maxRisk?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1) minConfidence?: number | null;
  @IsEnum(PolicyDecision) decision: PolicyDecision;
}

export class UpdatePolicyRuleDto {
  @IsOptional() @IsString() @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) priority?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsIn(ACTIONS, { each: true }) actionTypes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) environments?: string[];
  @IsOptional() @IsArray() @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], { each: true }) severities?: string[];
  @IsOptional() @IsIn(['low', 'medium', 'high']) maxRisk?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1) minConfidence?: number | null;
  @IsOptional() @IsEnum(PolicyDecision) decision?: PolicyDecision;
}

export class SetAutonomyDto {
  @IsIn(AUTONOMY_MODES) mode: AutonomyMode;
  @IsOptional() @IsString() @MaxLength(80) actor?: string;
}

export class ActorDto {
  @IsOptional() @IsString() @MaxLength(80) actor?: string;
}
