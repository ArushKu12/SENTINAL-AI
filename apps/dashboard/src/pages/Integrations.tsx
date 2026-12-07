import { useQuery } from '@tanstack/react-query';
import { Boxes, Cpu, Gauge, Lock, Plug, Wrench } from 'lucide-react';

import { Badge, Card, CardHeader, ErrorBox, JsonView, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { human } from '../lib/format';
import type { SystemIntegrations } from '../lib/types';

const ROLE = [
  { key: 'metrics', title: 'Numbers (metrics)', icon: Gauge, text: 'Error rates, speed and traffic, compared with an hour earlier.' },
  { key: 'cluster', title: 'Apps (cluster)', icon: Boxes, text: 'Whether your apps are running, their logs and recent changes. Read-only.' },
  { key: 'executor', title: 'Fixer', icon: Wrench, text: 'Runs the fixes on the allowed list.' },
] as const;

function healthy(h: Record<string, unknown> | undefined) {
  if (!h) return null;
  const s = String(h.status ?? h.ok ?? '');
  return s === 'ok' || s === 'true' || s === 'healthy';
}

export function Integrations() {
  const q = useQuery({
    queryKey: ['system-integrations'],
    queryFn: () => api<SystemIntegrations>('/system/integrations'),
    refetchInterval: 15000,
  });
  if (q.isLoading) return <Loading />;
  if (q.isError)
    return (
      <>
        <PageHeader title="Connections" />
        <ErrorBox error={q.error} />
      </>
    );
  const s = q.data!;

  return (
    <>
      <PageHeader
        title="Connections"
        sub="What SENTINEL can see (numbers, apps) and what it can do (fixes). Set up with environment variables on the agent."
        right={
          <div className="flex gap-2">
            <Badge tone={s.mode === 'mock' ? 'violet' : 'blue'}>mode: {s.mode}</Badge>
            <Badge tone={s.remediation_enabled ? 'green' : 'gray'} dot>
              fixes {s.remediation_enabled ? 'allowed' : 'switched off'}
            </Badge>
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        {ROLE.map(({ key, title, icon: Icon, text }) => {
          const provider = s.providers[key];
          const h = key === 'executor' ? undefined : s.health[key];
          const ok = healthy(h);
          return (
            <Card key={key} className="p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-mute">
                  <Icon className="h-4 w-4" /> {title}
                </div>
                {ok != null && (
                  <Badge tone={ok ? 'green' : 'red'} dot>
                    {ok ? 'healthy' : 'unhealthy'}
                  </Badge>
                )}
              </div>
              <div className="mt-3 text-[20px] font-semibold tracking-tight text-white capitalize">{provider}</div>
              <p className="mt-1 text-xs leading-relaxed text-mute">{text}</p>
              {h && (
                <div className="mt-3">
                  <JsonView value={h} maxHeight={120} />
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader
          icon={<Plug className="h-4 w-4" />}
          title="Fixes SENTINEL knows"
          sub="The complete list. The AI can only suggest these; anything else is refused."
          right={<Badge>executor: {s.catalog.executor}</Badge>}
        />
        <div className="divide-y divide-line">
          {s.catalog.actions.map((a) => (
            <div key={a.type} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <Cpu className="h-4 w-4 text-mute" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-medium text-white">{a.title}</span>
                  <span className="font-mono text-[11px] text-mute">{a.type}</span>
                </div>
                <p className="mt-0.5 text-xs text-mute">{a.description}</p>
              </div>
              <Badge tone={a.default_risk === 'low' ? 'green' : a.default_risk === 'medium' ? 'amber' : 'red'}>{a.default_risk} risk</Badge>
              <Badge>{a.reversible ? 'reversible' : 'not reversible'}</Badge>
              {a.available ? (
                <Badge tone="green" dot>
                  available
                </Badge>
              ) : (
                <Badge tone="gray">
                  <Lock className="h-3 w-3" /> unavailable
                </Badge>
              )}
            </div>
          ))}
        </div>
        <div className="border-t border-line px-5 py-3 text-xs text-mute">
          Available = supported by the configured executor ∩ <span className="font-mono">REMEDIATION_ALLOWED_ACTIONS</span>
          {!s.remediation_enabled && (
            <>
              {' '}
              · set <span className="font-mono text-soft">REMEDIATION_ENABLED=true</span> on the runtime to allow execution
            </>
          )}
          . Supported now: {s.supported_actions.map(human).join(', ') || 'none'}.
        </div>
      </Card>
    </>
  );
}
