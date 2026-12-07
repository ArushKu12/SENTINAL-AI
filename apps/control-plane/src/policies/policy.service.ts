import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePolicyRuleDto, UpdatePolicyRuleDto } from './policy.dto';
import { AUTONOMY_MODES, ActionFacts, AutonomyMode, DEFAULT_RULES, PolicyResult, evaluatePolicy } from './policy-engine';

const AUTONOMY_KEY = 'autonomy_mode';

@Injectable()
export class PolicyService implements OnModuleInit {
  private readonly logger = new Logger(PolicyService.name);
  private readonly defaultMode: AutonomyMode;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    const env = String(config.get('AUTONOMY_MODE') ?? 'SUPERVISED').toUpperCase() as AutonomyMode;
    this.defaultMode = AUTONOMY_MODES.includes(env) ? env : 'SUPERVISED';
  }

  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      if ((await this.prisma.policyRule.count()) === 0) {
        await this.prisma.policyRule.createMany({ data: DEFAULT_RULES.map((r) => ({ ...r, enabled: true })) });
        await this.audit.record({ actor: 'system', action: 'policy.seeded', entityType: 'policy', details: { rules: DEFAULT_RULES.length } });
        this.logger.log(`seeded ${DEFAULT_RULES.length} default policy rules`);
      }
    } catch (err) {
      this.logger.error(`policy seeding failed: ${String(err)}`);
    }
  }

  async getAutonomyMode(): Promise<AutonomyMode> {
    const row = await this.prisma.setting.findUnique({ where: { key: AUTONOMY_KEY } });
    const value = row?.value as AutonomyMode | undefined;
    return value && AUTONOMY_MODES.includes(value) ? value : this.defaultMode;
  }

  async setAutonomyMode(mode: AutonomyMode, actor: string) {
    const previous = await this.getAutonomyMode();
    await this.prisma.$transaction(async (tx) => {
      await tx.setting.upsert({
        where: { key: AUTONOMY_KEY },
        create: { key: AUTONOMY_KEY, value: mode, updatedBy: actor },
        update: { value: mode, updatedBy: actor },
      });
      await this.audit.record({ actor, action: 'autonomy.changed', entityType: 'setting', entityId: AUTONOMY_KEY, details: { previous, mode } }, tx);
    });
    return { mode };
  }

  listRules() {
    return this.prisma.policyRule.findMany({ orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }] });
  }

  async evaluate(facts: ActionFacts): Promise<PolicyResult & { mode: AutonomyMode }> {
    const [rules, mode] = await Promise.all([this.prisma.policyRule.findMany(), this.getAutonomyMode()]);
    return { ...evaluatePolicy(rules, facts, mode), mode };
  }

  async createRule(dto: CreatePolicyRuleDto, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.policyRule.create({
        data: {
          ...dto,
          actionTypes: dto.actionTypes ?? [],
          environments: dto.environments ?? [],
          severities: dto.severities ?? [],
        },
      });
      await this.audit.record({ actor, action: 'policy.created', entityType: 'policy', entityId: rule.id, details: { ...rule } as object }, tx);
      return rule;
    });
  }

  async updateRule(id: string, dto: UpdatePolicyRuleDto, actor: string) {
    const before = await this.prisma.policyRule.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Policy rule not found');
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.policyRule.update({ where: { id }, data: dto });
      await this.audit.record({ actor, action: 'policy.updated', entityType: 'policy', entityId: id, details: { before, after: rule } as object }, tx);
      return rule;
    });
  }

  async deleteRule(id: string, actor: string) {
    const before = await this.prisma.policyRule.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Policy rule not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.policyRule.delete({ where: { id } });
      await this.audit.record({ actor, action: 'policy.deleted', entityType: 'policy', entityId: id, details: { before } as object }, tx);
    });
    return { deleted: true };
  }
}
