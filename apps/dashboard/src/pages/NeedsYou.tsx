import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, PartyPopper } from 'lucide-react';
import { Link } from 'react-router-dom';

import { ActionCard } from '../components/ActionCard';
import { Card, CardHeader, Empty, ErrorBox, Loading, PageHeader, SeverityBadge } from '../components/ui';
import { api } from '../lib/api';
import { timeAgo } from '../lib/format';
import type { AttentionItem, RemediationAction } from '../lib/types';

/** Everything waiting for a person, in one place. */
export function NeedsYou() {
  const fixes = useQuery({
    queryKey: ['actions', 'PENDING_APPROVAL'],
    queryFn: () => api<RemediationAction[]>('/actions?status=PENDING_APPROVAL&limit=100'),
    refetchInterval: 4000,
  });
  const attention = useQuery({
    queryKey: ['attention'],
    queryFn: () => api<AttentionItem[]>('/incidents/attention'),
    refetchInterval: 4000,
  });

  if (fixes.isLoading || attention.isLoading) return <Loading />;
  if (fixes.isError) return <ErrorBox error={fixes.error} />;
  if (attention.isError) return <ErrorBox error={attention.error} />;
  const other = attention.data!.filter((a) => a.attention.kind !== 'approval');
  const nothing = fixes.data!.length === 0 && other.length === 0;

  return (
    <>
      <PageHeader
        title="Needs you"
        sub="Everything waiting for a person. When this page is empty, there is nothing for you to do."
        right={
          <Link to="/fixes" className="text-xs text-mute hover:text-white">
            History of all fixes →
          </Link>
        }
      />

      {nothing && (
        <Card>
          <Empty icon={<PartyPopper className="h-6 w-6" />} title="All clear">
            Nothing needs you right now. SENTINEL will list things here when it needs a decision.
          </Empty>
        </Card>
      )}

      {fixes.data!.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-1 text-[15px] font-semibold text-white">Fixes waiting for your approval ({fixes.data!.length})</h2>
          <p className="mb-3 text-xs text-mute">Read the "Why", then approve to run it or reject it.</p>
          <div className="grid gap-4 xl:grid-cols-2">
            {fixes.data!.map((a) => (
              <ActionCard key={a.id} action={a} showIncident />
            ))}
          </div>
        </section>
      )}

      {other.length > 0 && (
        <Card>
          <CardHeader
            icon={<AlertTriangle className="h-4 w-4 text-amber-300" />}
            title={`Incidents the AI handed over to you (${other.length})`}
            sub="SENTINEL could not finish these by itself. Open one to see why."
          />
          <AttentionList items={other} />
        </Card>
      )}
    </>
  );
}

export function AttentionList({ items }: { items: AttentionItem[] }) {
  return (
    <div className="divide-y divide-line">
      {items.map(({ incident: i, attention }) => (
        <Link key={i.id} to={`/incidents/${i.id}`} className="group flex items-center gap-4 px-5 py-3.5 hover:bg-panel-2/50">
          <SeverityBadge severity={i.severity} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-white">{i.title}</div>
            <div className="mt-0.5 text-xs text-amber-200/80">{attention.reason}</div>
          </div>
          <span className="hidden text-[11px] text-mute sm:inline">{timeAgo(i.startedAt)}</span>
          <ChevronRight className="h-4 w-4 text-mute group-hover:text-white" />
        </Link>
      ))}
    </div>
  );
}
