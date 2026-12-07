import { DEFAULT_RULES, RuleLike, evaluatePolicy, ruleMatches } from './policy-engine';

const rules: RuleLike[] = DEFAULT_RULES.map((r, i) => ({ ...r, id: `r${i + 1}`, enabled: true }));
const facts = (over: Partial<Parameters<typeof evaluatePolicy>[1]> = {}) => ({
  actionType: 'restart_workload',
  environment: 'demo',
  severity: 'CRITICAL',
  risk: 'low',
  confidence: 0.9,
  ...over,
});

describe('evaluatePolicy', () => {
  it('auto-approves a low-risk, high-confidence restart in AUTONOMOUS mode', () => {
    expect(evaluatePolicy(rules, facts(), 'AUTONOMOUS')).toMatchObject({ decision: 'AUTO_APPROVE', ruleId: 'r2' });
  });

  it('SUPERVISED mode downgrades auto-approval to approval', () => {
    const r = evaluatePolicy(rules, facts(), 'SUPERVISED');
    expect(r.decision).toBe('REQUIRE_APPROVAL');
    expect(r.reason).toMatch(/SUPERVISED/);
  });

  it('production always needs a human, even when another rule would auto-approve', () => {
    expect(evaluatePolicy(rules, facts({ environment: 'Production' }), 'AUTONOMOUS')).toMatchObject({ decision: 'REQUIRE_APPROVAL', ruleId: 'r1' });
  });

  it('low confidence falls through to the safe default', () => {
    expect(evaluatePolicy(rules, facts({ confidence: 0.5 }), 'AUTONOMOUS')).toMatchObject({ decision: 'REQUIRE_APPROVAL', ruleId: null });
  });

  it('medium risk is above maxRisk=low', () => {
    expect(evaluatePolicy(rules, facts({ risk: 'medium' }), 'AUTONOMOUS').decision).toBe('REQUIRE_APPROVAL');
  });

  it('unknown risk is treated as high', () => {
    expect(ruleMatches(rules[1], facts({ risk: 'banana' }))).toBe(false);
  });

  it('first matching rule by priority wins and DENY is respected', () => {
    const deny: RuleLike = { ...rules[1], id: 'deny', name: 'freeze', priority: 1, actionTypes: [], maxRisk: null, minConfidence: null, decision: 'DENY' };
    expect(evaluatePolicy([...rules, deny], facts(), 'AUTONOMOUS')).toMatchObject({ decision: 'DENY', ruleId: 'deny' });
  });

  it('disabled rules are ignored', () => {
    const off = rules.map((r) => ({ ...r, enabled: false }));
    expect(evaluatePolicy(off, facts(), 'AUTONOMOUS').ruleId).toBeNull();
  });
});
