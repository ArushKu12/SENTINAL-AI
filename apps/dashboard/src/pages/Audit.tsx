import { useInfiniteQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge, Button, Card, Collapsible, Empty, ErrorBox, JsonView, Loading, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import type { AuditEntry } from '../lib/types';

const PAGE = 50;

export function Audit() {
  const q = useInfiniteQuery({
    queryKey: ['audit'],
    queryFn: ({ pageParam }) => api<AuditEntry[]>(`/audit?limit=${PAGE}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 10000,
  });
  const rows = q.data?.pages.flat() ?? [];

  return (
    <>
      <PageHeader
        title="Activity log"
        sub="Every decision, by a person or by SENTINEL, with who made it and when."
      />
      <Card>
        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <div className="p-4">
            <ErrorBox error={q.error} />
          </div>
        ) : !rows.length ? (
          <Empty icon={<ScrollText className="h-6 w-6" />} title="No audit entries yet" />
        ) : (
          <div className="divide-y divide-line">
            {rows.map((r) => (
              <Collapsible
                key={r.id}
                head={() => (
                  <div className="grid grid-cols-[150px_1fr_auto] items-center gap-4 px-5 py-3 text-[13px] hover:bg-panel-2/40 md:grid-cols-[170px_190px_1fr_auto]">
                    <span className="font-mono text-[11px] text-mute">{new Date(r.createdAt).toLocaleString()}</span>
                    <span className="truncate">
                      <Badge tone={r.actor.startsWith('user:') ? 'blue' : 'violet'}>{r.actor}</Badge>
                    </span>
                    <span className="hidden truncate font-mono text-xs text-soft md:block">{r.action}</span>
                    <span className="text-[11px] text-mute">
                      {r.entityType}
                      {r.incidentId && (
                        <Link
                          to={`/incidents/${r.incidentId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="ml-2 text-brand/80 hover:text-brand"
                        >
                          incident →
                        </Link>
                      )}
                    </span>
                  </div>
                )}
              >
                <div className="px-5 pb-4">
                  <JsonView value={r.details} maxHeight={240} />
                </div>
              </Collapsible>
            ))}
          </div>
        )}
        {q.hasNextPage && (
          <div className="border-t border-line p-3 text-center">
            <Button size="sm" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
              Load more
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
