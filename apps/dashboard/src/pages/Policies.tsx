import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bot, Pencil, Plus, Power, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { useState } from 'react';

import { Badge, Button, Card, CardHeader, Empty, ErrorBox, Loading, PageHeader } from '../components/ui';
import { api, settings } from '../lib/api';
import { human, pct } from '../lib/format';
import type { AutonomyMode, PolicyDecision, PolicyRule } from '../lib/types';
import { actionLabel, DECISION_LABEL, MODE } from '../lib/words';

const MODES: { mode: AutonomyMode; title: string; text: string; icon: typeof Bot }[] = [
  { mode: 'OFF', title: MODE.OFF.name, text: MODE.OFF.text, icon: Power },
  { mode: 'SUPERVISED', title: MODE.SUPERVISED.name, text: MODE.SUPERVISED.text + ' Recommended to start.', icon: UserCheck },
  { mode: 'AUTONOMOUS', title: MODE.AUTONOMOUS.name, text: MODE.AUTONOMOUS.text, icon: Bot },
];

const DECISION_TONE: Record<PolicyDecision, 'green' | 'amber' | 'red'> = {
  AUTO_APPROVE: 'green',
  REQUIRE_APPROVAL: 'amber',
  DENY: 'red',
};
const ACTIONS = ['restart_workload', 'scale_workload', 'rollback_workload', 'delete_pod'];
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export function Policies() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['policies'], queryFn: () => api<{ autonomyMode: AutonomyMode; rules: PolicyRule[] }>('/policies') });
  const actor = encodeURIComponent(settings.actor);
  const refresh = () => qc.invalidateQueries();
  const setMode = useMutation({
    mutationFn: (mode: AutonomyMode) => api('/policies/autonomy', { method: 'PUT', json: { mode, actor: settings.actor } }),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: (r: PolicyRule) => api(`/policies/rules/${r.id}?actor=${actor}`, { method: 'PATCH', json: { enabled: !r.enabled } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (r: PolicyRule) => api(`/policies/rules/${r.id}?actor=${actor}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const [editing, setEditing] = useState<PolicyRule | 'new' | null>(null);

  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorBox error={q.error} />;
  const { autonomyMode, rules } = q.data!;

  return (
    <>
      <PageHeader
        title="Rules"
        sub="Decide how much SENTINEL may do on its own. First pick a mode, then fine-tune with the rules below."
      />

      <div className="mb-6 grid gap-4 md:grid-cols-3">
        {MODES.map(({ mode, title, text, icon: Icon }) => (
          <button
            key={mode}
            onClick={() => mode !== autonomyMode && setMode.mutate(mode)}
            className={clsx(
              'rounded-xl border p-5 text-left transition-all',
              mode === autonomyMode
                ? 'border-brand/50 bg-brand/[0.06] shadow-[0_0_0_4px_rgba(52,211,153,0.07)]'
                : 'border-line bg-panel/60 hover:border-line-strong',
            )}
          >
            <div className="flex items-center justify-between">
              <Icon className={clsx('h-5 w-5', mode === autonomyMode ? 'text-brand' : 'text-mute')} />
              {mode === autonomyMode && <Badge tone="green">active</Badge>}
            </div>
            <div className="mt-3 text-[15px] font-semibold text-white">{title}</div>
            <p className="mt-1 text-xs leading-relaxed text-mute">{text}</p>
          </button>
        ))}
      </div>

      <Card>
        <CardHeader
          icon={<ShieldCheck className="h-4 w-4" />}
          title="Rules for fixes"
          sub="Checked from top to bottom; the first rule that fits a fix decides. If none fits, the fix waits for you."
          right={
            <Button size="sm" onClick={() => setEditing('new')}>
              <Plus className="h-3.5 w-3.5" /> New rule
            </Button>
          }
        />
        {editing && <RuleForm rule={editing === 'new' ? null : editing} onDone={() => (setEditing(null), refresh())} />}
        {rules.length ? (
          <div className="divide-y divide-line">
            {rules.map((r) => (
              <div key={r.id} className={clsx('flex flex-wrap items-center gap-4 px-5 py-4', !r.enabled && 'opacity-50')}>
                <span className="w-10 font-mono text-xs text-mute" title="Order: lower runs first">#{r.priority}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-white">{r.name}</span>
                    <Badge tone={DECISION_TONE[r.decision]}>{DECISION_LABEL[r.decision]}</Badge>
                  </div>
                  {r.description && <p className="mt-0.5 text-xs text-mute">{r.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Cond label="fixes" values={r.actionTypes.map(actionLabel)} />
                    <Cond label="environment" values={r.environments} />
                    <Cond label="severity" values={r.severities} />
                    {r.maxRisk && <Badge>risk {r.maxRisk} or lower</Badge>}
                    {r.minConfidence != null && <Badge>AI at least {pct(r.minConfidence)} sure</Badge>}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => toggle.mutate(r)}>
                    {r.enabled ? 'Disable' : 'Enable'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => confirm(`Delete rule “${r.name}”?`) && remove.mutate(r)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No rules">Every action will require approval.</Empty>
        )}
      </Card>
    </>
  );
}

function Cond({ label, values }: { label: string; values: string[] }) {
  return (
    <span className="rounded border border-line bg-ink/50 px-1.5 py-0.5 text-[11px] text-mute">
      {label}: <span className="text-soft">{values.length ? values.join(', ') : 'any'}</span>
    </span>
  );
}

function RuleForm({ rule, onDone }: { rule: PolicyRule | null; onDone: () => void }) {
  const [form, setForm] = useState({
    name: rule?.name ?? '',
    description: rule?.description ?? '',
    priority: rule?.priority ?? 100,
    actionTypes: rule?.actionTypes ?? [],
    environments: (rule?.environments ?? []).join(', '),
    severities: rule?.severities ?? [],
    maxRisk: rule?.maxRisk ?? '',
    minConfidence: rule?.minConfidence != null ? String(rule.minConfidence) : '',
    decision: rule?.decision ?? ('REQUIRE_APPROVAL' as PolicyDecision),
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        description: form.description || undefined,
        priority: Number(form.priority),
        actionTypes: form.actionTypes,
        environments: form.environments.split(',').map((s) => s.trim()).filter(Boolean),
        severities: form.severities,
        maxRisk: form.maxRisk || null,
        minConfidence: form.minConfidence === '' ? null : Number(form.minConfidence),
        decision: form.decision,
      };
      const actor = encodeURIComponent(settings.actor);
      return rule
        ? api(`/policies/rules/${rule.id}?actor=${actor}`, { method: 'PATCH', json: body })
        : api(`/policies/rules?actor=${actor}`, { method: 'POST', json: body });
    },
    onSuccess: onDone,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm({ ...form, [k]: v });
  const toggleIn = (k: 'actionTypes' | 'severities', v: string) =>
    set(k, form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v]);
  const input = 'h-9 w-full rounded-lg border border-line-strong bg-ink/60 px-3 text-[13px] text-white outline-none focus:border-brand/60';

  return (
    <form
      onSubmit={(e) => (e.preventDefault(), save.mutate())}
      className="grid gap-4 border-b border-line bg-ink/30 p-5 md:grid-cols-2"
    >
      <Field label="Name">
        <input className={input} value={form.name} onChange={(e) => set('name', e.target.value)} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Priority (lower runs first)">
          <input className={input} type="number" min={0} value={form.priority} onChange={(e) => set('priority', Number(e.target.value))} />
        </Field>
        <Field label="Decision">
          <select className={input} value={form.decision} onChange={(e) => set('decision', e.target.value as PolicyDecision)}>
            <option value="AUTO_APPROVE">Auto approve</option>
            <option value="REQUIRE_APPROVAL">Require approval</option>
            <option value="DENY">Deny</option>
          </select>
        </Field>
      </div>
      <Field label="Description" className="md:col-span-2">
        <input className={input} value={form.description} onChange={(e) => set('description', e.target.value)} />
      </Field>
      <Field label="Actions (none = any)">
        <Chips options={ACTIONS} selected={form.actionTypes} onToggle={(v) => toggleIn('actionTypes', v)} />
      </Field>
      <Field label="Severities (none = any)">
        <Chips options={SEVERITIES} selected={form.severities} onToggle={(v) => toggleIn('severities', v)} />
      </Field>
      <Field label="Environments, comma separated (empty = any)">
        <input className={input} value={form.environments} onChange={(e) => set('environments', e.target.value)} placeholder="staging, demo" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Max risk">
          <select className={input} value={form.maxRisk} onChange={(e) => set('maxRisk', e.target.value)}>
            <option value="">any</option>
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
          </select>
        </Field>
        <Field label="Min confidence (0–1)">
          <input className={input} type="number" step="0.05" min={0} max={1} value={form.minConfidence} onChange={(e) => set('minConfidence', e.target.value)} />
        </Field>
      </div>
      <div className="flex items-center justify-end gap-2 md:col-span-2">
        {save.isError && <span className="mr-auto text-xs text-rose-300">{(save.error as Error).message}</span>}
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          {rule ? 'Save rule' : 'Create rule'}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="mb-1.5 block text-[11px] font-medium text-mute">{label}</span>
      {children}
    </label>
  );
}

function Chips({ options, selected, onToggle }: { options: string[]; selected: string[]; onToggle: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          type="button"
          key={o}
          onClick={() => onToggle(o)}
          className={clsx(
            'rounded-md border px-2 py-1 text-xs',
            selected.includes(o) ? 'border-brand/50 bg-brand/10 text-brand' : 'border-line-strong text-mute hover:text-soft',
          )}
        >
          {human(o)}
        </button>
      ))}
    </div>
  );
}
