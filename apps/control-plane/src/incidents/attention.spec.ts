import { attentionFor } from './attention';

const base = { status: 'INVESTIGATING', actions: [], investigations: [{ status: 'COMPLETED' }], incidentEvents: [] };
const ev = (...types: string[]) => types.map((eventType) => ({ eventType }));

describe('attentionFor', () => {
  it('ignores incidents that are resolved or being fixed', () => {
    expect(attentionFor({ ...base, status: 'RESOLVED' })).toBeNull();
    expect(attentionFor({ ...base, status: 'VERIFYING' })).toBeNull();
    expect(attentionFor({ ...base, actions: [{ status: 'EXECUTING' }] })).toBeNull();
  });

  it('stays quiet while the AI is working', () => {
    expect(attentionFor({ ...base, investigations: [{ status: 'RUNNING' }] })).toBeNull();
  });

  it('flags pending approvals first', () => {
    const a = attentionFor({ ...base, actions: [{ status: 'REJECTED' }, { status: 'PENDING_APPROVAL' }], incidentEvents: ev('ACTION_REJECTED') });
    expect(a?.kind).toBe('approval');
  });

  it('uses the most recent meaningful event', () => {
    expect(attentionFor({ ...base, incidentEvents: ev('STATUS_CHANGED', 'VERIFICATION_FAILED', 'ACTION_SUCCEEDED') })?.kind).toBe('not_recovered');
    expect(attentionFor({ ...base, incidentEvents: ev('REMEDIATION_SKIPPED', 'INVESTIGATION_COMPLETED') })?.kind).toBe('no_fix');
    // A newer investigation supersedes an older failed fix.
    expect(attentionFor({ ...base, incidentEvents: ev('INVESTIGATION_COMPLETED', 'ACTION_FAILED') })?.kind).toBe('review');
  });

  it('handles failed and missing investigations', () => {
    expect(attentionFor({ ...base, investigations: [{ status: 'FAILED' }] })?.kind).toBe('investigation_failed');
    expect(attentionFor({ ...base, status: 'OPEN', investigations: [] })?.kind).toBe('not_investigated');
  });
});
