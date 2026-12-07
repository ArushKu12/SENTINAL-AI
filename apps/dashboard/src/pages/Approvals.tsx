import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';

import { ActionCard } from '../components/ActionCard';
import { Empty, ErrorBox, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import type { ActionStatus, RemediationAction } from '../lib/types';

const TABS: { key: ActionStatus | ''; label: string }[] = [
  { key: '', label: 'All fixes' },
  { key: 'PENDING_APPROVAL', label: 'Waiting for you' },
  { key: 'SUCCEEDED', label: 'Succeeded' },
  { key: 'FAILED', label: 'Failed' },
  { key: 'REJECTED', label: 'Rejected' },
];

export function Approvals() {
  const [tab, setTab] = useState<ActionStatus | ''>('');
  const q = useQuery({
    queryKey: ['actions', tab],
    queryFn: () => api<RemediationAction[]>(`/actions?limit=100${tab ? `&status=${tab}` : ''}`),
    refetchInterval: 4000,
  });

  return (
    <>
      <PageHeader
        title="All fixes"
        sub="Every fix the AI suggested, and what happened to it."
      />
      <div className="mb-5 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.key || 'all'}
            onClick={() => setTab(t.key)}
            className={clsx(
              '-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors',
              tab === t.key ? 'border-brand text-white' : 'border-transparent text-mute hover:text-soft',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} />
      ) : q.data!.length ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {q.data!.map((a) => (
            <ActionCard key={a.id} action={a} showIncident />
          ))}
        </div>
      ) : (
        <Empty icon={<CheckCircle2 className="h-6 w-6" />} title={tab === 'PENDING_APPROVAL' ? 'Nothing waiting for you' : 'No fixes here yet'}>
          {tab === 'PENDING_APPROVAL' && 'Fixes that your rules say need a person appear here.'}
        </Empty>
      )}
    </>
  );
}
