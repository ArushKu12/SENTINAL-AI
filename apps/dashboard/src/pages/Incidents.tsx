import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Search, Siren } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Button, Card, Empty, ErrorBox, Loading, PageHeader, SeverityBadge, StatusBadge } from '../components/ui';
import { api } from '../lib/api';
import { between, timeAgo } from '../lib/format';
import type { Incident, IncidentStatus, Paginated, Severity } from '../lib/types';
import { STATUS_LABEL } from '../lib/words';

const STATUSES: (IncidentStatus | '')[] = ['', 'OPEN', 'INVESTIGATING', 'REMEDIATING', 'VERIFYING', 'RESOLVED', 'FAILED'];
const SEVERITIES: (Severity | '')[] = ['', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

export function Incidents() {
  const [status, setStatus] = useState<IncidentStatus | ''>('');
  const [severity, setSeverity] = useState<Severity | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const qs = new URLSearchParams({ page: String(page), limit: '20' });
  if (status) qs.set('status', status);
  if (severity) qs.set('severity', severity);
  if (search.trim()) qs.set('search', search.trim());

  const q = useQuery({
    queryKey: ['incidents', qs.toString()],
    queryFn: () => api<Paginated<Incident>>(`/incidents?${qs}`),
    refetchInterval: 5000,
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Incidents" sub="Every alarm becomes an incident. Click one to see what happened and what to do." />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="relative min-w-56 flex-1">
            <Search className="absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-mute" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, service or key…"
              className="h-9 w-full rounded-lg border border-line-strong bg-ink/60 pr-3 pl-9 text-[13px] text-white outline-none placeholder:text-mute focus:border-brand/60"
            />
          </div>
          <Pills options={STATUSES} value={status} onChange={(v) => (setStatus(v), setPage(1))} />
          <select
            value={severity}
            onChange={(e) => (setSeverity(e.target.value as Severity | ''), setPage(1))}
            className="h-9 rounded-lg border border-line-strong bg-ink/60 px-3 text-[13px] text-white outline-none"
          >
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s || 'Any severity'}
              </option>
            ))}
          </select>
        </div>

        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <div className="p-4">
            <ErrorBox error={q.error} />
          </div>
        ) : !q.data?.data.length ? (
          <Empty icon={<Siren className="h-6 w-6" />} title="No incidents match" />
        ) : (
          <table className="w-full text-left text-[13px]">
            <thead className="text-[11px] tracking-wider text-mute uppercase">
              <tr className="border-b border-line">
                <th className="px-5 py-2.5 font-medium">Incident</th>
                <th className="px-3 py-2.5 font-medium">Severity</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Alarms</th>
                <th className="hidden px-3 py-2.5 font-medium md:table-cell">Fixes</th>
                <th className="px-3 py-2.5 font-medium">Started</th>
                <th className="hidden px-5 py-2.5 text-right font-medium lg:table-cell">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {q.data.data.map((i) => (
                <tr key={i.id} className="group hover:bg-panel-2/50">
                  <td className="px-5 py-3">
                    <Link to={`/incidents/${i.id}`} className="block">
                      <div className="font-medium text-white group-hover:text-brand">{i.title}</div>
                      <div className="font-mono text-[11px] text-mute">
                        {i.incidentKey} · {i.service} · {i.environment}
                      </div>
                    </Link>
                  </td>
                  <td className="px-3 py-3">
                    <SeverityBadge severity={i.severity} />
                  </td>
                  <td className="px-3 py-3">
                    <StatusBadge status={i.status} />
                  </td>
                  <td className="hidden px-3 py-3 font-mono text-soft md:table-cell">{i._count?.alerts ?? '–'}</td>
                  <td className="hidden px-3 py-3 font-mono text-soft md:table-cell">{i._count?.actions ?? '–'}</td>
                  <td className="px-3 py-3 text-xs text-mute">{timeAgo(i.startedAt)}</td>
                  <td className="hidden px-5 py-3 text-right font-mono text-xs text-soft lg:table-cell">
                    {between(i.startedAt, i.resolvedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {q.data && q.data.pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-xs text-mute">
            <span>
              Page {q.data.pagination.page} of {q.data.pagination.totalPages} · {q.data.pagination.total} incidents
            </span>
            <div className="flex gap-2">
              <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button size="sm" disabled={page >= q.data.pagination.totalPages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

function Pills<T extends string>({ options, value, onChange }: { options: T[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-ink/40 p-1">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(o)}
          className={clsx(
            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
            value === o ? 'bg-panel-2 text-white shadow-[inset_0_0_0_1px_var(--color-line-strong)]' : 'text-mute hover:text-soft',
          )}
        >
          {o ? ((STATUS_LABEL as Record<string, string>)[o] ?? o) : 'All'}
        </button>
      ))}
    </div>
  );
}
