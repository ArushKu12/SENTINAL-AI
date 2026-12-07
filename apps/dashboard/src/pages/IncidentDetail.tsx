import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Brain,
  CheckCircle2,
  ChevronRight,
  FlaskConical,
  History,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ActionCard } from '../components/ActionCard';
import { Lifecycle } from '../components/Lifecycle';
import { Timeline } from '../components/Timeline';
import { useTour } from '../components/Tour';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Collapsible,
  Empty,
  ErrorBox,
  JsonView,
  Loading,
  Meter,
  SeverityBadge,
  SignalDot,
  StatusBadge,
} from '../components/ui';
import { api, settings } from '../lib/api';
import { between, clock, duration, pct, timeAgo } from '../lib/format';
import type { Evidence, IncidentDetail, Investigation, Verification } from '../lib/types';
import { SIGNAL_LABEL } from '../lib/words';

export function IncidentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [cluesOpen, setCluesOpen] = useState(false);
  useTour('incident');

  const incident = useQuery({
    queryKey: ['incident', id],
    queryFn: () => api<IncidentDetail>(`/incidents/${id}`),
    refetchInterval: 3000,
  });
  const latest = incident.data?.investigations[0];
  const investigation = useQuery({
    queryKey: ['investigation', latest?.id, latest?.status],
    queryFn: () => api<Investigation>(`/investigations/${latest!.id}`),
    enabled: !!latest && latest.status === 'COMPLETED',
    staleTime: Infinity,
  });
  const rerun = useMutation({
    mutationFn: () => api(`/incidents/${id}/investigations`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const resolve = useMutation({
    mutationFn: () => api(`/incidents/${id}/resolve`, { method: 'POST', json: { actor: settings.actor } }),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (incident.isLoading) return <Loading />;
  if (incident.isError) return <ErrorBox error={incident.error} />;
  const i = incident.data!;
  const running = !!latest && (latest.status === 'QUEUED' || latest.status === 'RUNNING');
  const open = i.status !== 'RESOLVED';

  const showClue = (eid: string) => {
    setCluesOpen(true);
    setTimeout(() => document.getElementById(`ev-${eid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };
  const onResolve = () => {
    if (confirm('Mark this incident as resolved?\n\nUse this when you fixed it yourself or it is no longer a problem. Any fix still waiting for approval will be cancelled.'))
      resolve.mutate();
  };

  return (
    <>
      <Link to="/incidents" className="mb-4 inline-flex items-center gap-1.5 text-xs text-mute hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> All incidents
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <SeverityBadge severity={i.severity} />
            <StatusBadge status={i.status} />
            {investigation.data?.validation?.evidence_is_synthetic && (
              <Badge tone="violet">
                <FlaskConical className="h-3 w-3" /> demo data
              </Badge>
            )}
            <span className="font-mono text-[11px] text-mute">{i.incidentKey}</span>
          </div>
          <h1 className="text-[22px] font-semibold tracking-tight text-white">{i.title}</h1>
          <p className="mt-1 text-sm text-mute">
            Service <span className="font-mono text-soft">{i.service}</span> · started {timeAgo(i.startedAt)} ·{' '}
            {i.resolvedAt ? `resolved after ${between(i.startedAt, i.resolvedAt)}` : `open for ${between(i.startedAt, null)}`}
          </p>
        </div>
        {open && (
          <div className="flex gap-2">
            <Button onClick={() => rerun.mutate()} loading={rerun.isPending} disabled={running}>
              <RefreshCw className="h-3.5 w-3.5" /> Investigate again
            </Button>
            <Button onClick={onResolve} loading={resolve.isPending}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark resolved
            </Button>
          </div>
        )}
      </div>

      <Banner incident={i} running={running} />
      {resolve.isError && <div className="mb-4"><ErrorBox error={resolve.error} /></div>}

      <Card className="mb-6 px-6 py-5">
        <div data-tour="stepper">
          <Lifecycle incident={i} />
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <RcaCard latest={latest} full={investigation.data} running={running} onClue={showClue} />

          <Card>
            <CardHeader
              icon={<Wrench className="h-4 w-4" />}
              title="Suggested fix"
              sub="What the AI thinks will fix it. Your rules decide whether it runs on its own or waits for you."
            />
            <div className="space-y-3 p-4">
              {i.actions.length ? (
                i.actions.map((a) => <ActionCard key={a.id} action={a} />)
              ) : (
                <Empty title={running ? 'Not yet' : 'No fix suggested'}>
                  {running
                    ? 'The AI suggests a fix only after it finds the cause.'
                    : 'The AI only suggests a fix when the clues clearly support it and the fix is on the allowed list.'}
                </Empty>
              )}
            </div>
          </Card>

          {i.verifications.length > 0 && <Verifications items={i.verifications} />}

          {investigation.data?.evidence && (
            <Clues evidence={investigation.data.evidence} open={cluesOpen} setOpen={setCluesOpen} />
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <div data-tour="timeline">
              <CardHeader icon={<History className="h-4 w-4" />} title="What happened" sub="Newest first" />
            </div>
            <div className="scroll-thin max-h-[560px] overflow-y-auto p-5">
              <Timeline events={i.incidentEvents} />
            </div>
          </Card>
          <Card>
            <CardHeader icon={<Bell className="h-4 w-4" />} title={`Alarms (${i.alerts.length})`} sub="The alerts from your monitoring that opened this incident." />
            <div className="divide-y divide-line">
              {i.alerts.map((a) => (
                <div key={a.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-white">{a.alertName}</span>
                    <Badge tone={a.status === 'FIRING' ? 'red' : 'green'} dot>
                      {a.status === 'FIRING' ? 'ringing' : 'stopped'}
                    </Badge>
                  </div>
                  {a.payload.annotations?.summary && <p className="mt-1 text-xs text-mute">{a.payload.annotations.summary}</p>}
                  <div className="mt-1.5 text-[11px] text-mute">
                    received {a.receivedCount}× · first {timeAgo(a.startsAt)}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

/** One sentence that says what is going on and whether the reader must act. */
function Banner({ incident: i, running }: { incident: IncidentDetail; running: boolean }) {
  let tone: 'green' | 'blue' | 'violet' | 'amber' | 'gray' = 'gray';
  let icon: ReactNode = <Loader2 className="h-5 w-5 animate-spin" />;
  let title = '';
  let text = '';

  if (i.status === 'RESOLVED') {
    tone = 'green';
    icon = <CheckCircle2 className="h-5 w-5" />;
    title = 'Resolved. Nothing to do.';
    text = i.verifications.some((v) => v.status === 'RECOVERED')
      ? 'A fix ran and SENTINEL confirmed the service recovered.'
      : 'This incident was closed.';
  } else if (i.status === 'VERIFYING') {
    tone = 'blue';
    title = 'A fix ran. Checking that it worked…';
    text = 'SENTINEL waits about a minute, then re-reads the same numbers. If they are back to normal, it closes the incident by itself.';
  } else if (i.status === 'REMEDIATING') {
    tone = 'violet';
    title = 'Running the fix now…';
    text = 'This usually takes a few seconds.';
  } else if (i.attention) {
    tone = 'amber';
    icon = <AlertTriangle className="h-5 w-5" />;
    title = i.attention.kind === 'approval' ? 'Your approval is needed' : 'This needs you';
    text =
      i.attention.reason +
      (i.attention.kind === 'approval'
        ? ' See "Suggested fix" below.'
        : ' You can use "Investigate again" or "Mark resolved" above.');
  } else if (running) {
    tone = 'violet';
    title = 'The AI is investigating…';
    text = 'It is looking at your metrics, the app’s status and its logs. This usually takes about a minute. Nothing to do yet.';
  } else {
    title = 'Waiting';
    text = 'Nothing is happening on this incident right now.';
  }

  const styles = {
    green: 'border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-300',
    blue: 'border-sky-500/30 bg-sky-500/[0.07] text-sky-300',
    violet: 'border-violet-500/30 bg-violet-500/[0.07] text-violet-300',
    amber: 'border-amber-500/40 bg-amber-500/[0.09] text-amber-300',
    gray: 'border-line bg-panel text-soft',
  };
  return (
    <div data-tour="banner" className={clsx('mb-5 flex items-start gap-3 rounded-xl border px-5 py-4', styles[tone])}>
      <div className="mt-0.5 shrink-0">{icon}</div>
      <div>
        <div className="text-[15px] font-semibold">{title}</div>
        <div className="mt-0.5 text-[13px] leading-relaxed text-soft">{text}</div>
      </div>
    </div>
  );
}

function RcaCard({
  latest,
  full,
  running,
  onClue,
}: {
  latest?: Investigation;
  full?: Investigation;
  running: boolean;
  onClue: (id: string) => void;
}) {
  const shell = (body: ReactNode, extra?: { right?: ReactNode; className?: string }) => (
    <Card className={extra?.className}>
      <div data-tour="rca">
        <CardHeader icon={<Brain className="h-4 w-4" />} title="What went wrong" sub="The AI's explanation, checked against real data." right={extra?.right} />
      </div>
      {body}
    </Card>
  );

  if (!latest) return shell(<Empty title="Not investigated yet" />);
  if (running)
    return shell(
      <div className="relative overflow-hidden p-5 text-[13px] text-mute">
        <div className="shimmer absolute inset-0" />
        Working on it… usually about a minute.
      </div>,
    );
  if (latest.status === 'FAILED')
    return shell(
      <div className="p-5">
        <ErrorBox error={latest.error ?? 'unknown error'} />
      </div>,
    );
  const r = full?.report;
  if (!r) return shell(<Loading />);
  const rc = r.root_cause;
  const v = full.validation;
  const sure = { identified: 'Cause found', probable: 'Likely cause', inconclusive: 'Not sure' }[r.status];

  return shell(
    <div className="space-y-5 p-5">
      <p className="text-[14px] leading-relaxed text-soft">{r.summary}</p>

      {rc && (
        <div className="rounded-xl border border-line bg-ink/50 p-4">
          <div className="mb-2 flex items-center justify-between gap-3 text-[11px] font-medium tracking-wider text-mute uppercase">
            <span>Most likely cause</span>
            <span className="normal-case tracking-normal">
              How sure: <span className="font-mono text-soft">{pct(rc.confidence)}</span>
            </span>
          </div>
          <p className="text-[15px] font-medium text-white">{rc.statement}</p>
          <Meter value={rc.confidence} className="mt-3" />
          {rc.supporting_evidence.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-mute">
              Based on clues
              {rc.supporting_evidence.map((e) => (
                <button
                  key={e}
                  onClick={() => onClue(e)}
                  className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 hover:bg-sky-500/20"
                >
                  {e}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <div className="mb-1 text-[11px] font-medium tracking-wider text-mute uppercase">Who is affected</div>
        <p className="text-[13px] text-soft">{r.impact}</p>
      </div>

      <Collapsible
        head={(o) => (
          <span className="inline-flex items-center gap-1 text-xs text-mute hover:text-soft">
            <ChevronRight className={clsx('h-3.5 w-3.5 transition-transform', o && 'rotate-90')} />
            More details for engineers
          </span>
        )}
      >
        <div className="mt-3 space-y-4 border-l border-line pl-4 text-[13px]">
          <div className="text-xs text-mute">
            Verdict: <span className="text-soft">{sure}</span>
            {full.stats &&
              ` · ${full.stats.tool_calls} data lookups in ${duration(full.stats.duration_ms / 1000)} · model ${full.stats.model}`}
          </div>
          {r.hypotheses.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-medium text-mute">Other ideas the AI considered</div>
              {r.hypotheses.map((h, idx) => (
                <div key={idx} className="flex items-center gap-3 py-0.5">
                  <Meter value={h.likelihood} className="w-14 shrink-0" />
                  <span className="text-soft">{h.statement}</span>
                </div>
              ))}
            </div>
          )}
          {r.open_questions.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium text-mute">Questions still open</div>
              <ul className="list-inside list-disc text-mute">
                {r.open_questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          {v && (v.warnings.length > 0 || v.confidence_capped || v.fallback_used) && (
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-mute">
                <ShieldCheck className="h-3.5 w-3.5" /> Safety checks applied to the AI's answer
              </div>
              <ul className="space-y-0.5 text-xs text-mute">
                {v.fallback_used && <li>The AI's answer was unusable, so a simple automatic summary is shown instead.</li>}
                {v.confidence_capped && <li>"How sure" was lowered because the clues did not fully back it up.</li>}
                {v.warnings.map((w) => (
                  <li key={w}>· {w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Collapsible>
    </div>,
    { right: <Badge tone={r.status === 'inconclusive' ? 'gray' : r.status === 'identified' ? 'green' : 'amber'}>{sure}</Badge> },
  );
}

function Clues({ evidence, open, setOpen }: { evidence: Evidence[]; open: boolean; setOpen: (v: boolean) => void }) {
  const problems = evidence.filter((e) => e.signal === 'anomalous').length;
  return (
    <Card>
      <button onClick={() => setOpen(!open)} className="w-full text-left" data-tour="clues">
        <CardHeader
          icon={<Search className="h-4 w-4" />}
          title={`Clues the AI used (${evidence.length})`}
          sub={`Everything the AI looked at. ${problems} showed a problem. Red = problem, green = normal.`}
          right={<ChevronRight className={clsx('h-4 w-4 text-mute transition-transform', open && 'rotate-90')} />}
        />
      </button>
      {open && (
        <div className="divide-y divide-line">
          {evidence.map((e) => (
            <div key={e.id} id={`ev-${e.id}`}>
              <Collapsible
                head={(o) => (
                  <div className="flex items-center gap-3 px-5 py-3 hover:bg-panel-2/40">
                    <ChevronRight className={clsx('h-3.5 w-3.5 shrink-0 text-mute transition-transform', o && 'rotate-90')} />
                    <span className="w-7 font-mono text-[11px] text-mute">{e.id}</span>
                    <SignalDot signal={e.signal} />
                    <span className="min-w-0 flex-1 truncate text-[13px] text-soft">{e.summary}</span>
                    <span className="hidden text-[11px] text-mute sm:inline">{SIGNAL_LABEL[e.signal]}</span>
                  </div>
                )}
              >
                <div className="space-y-2 px-5 pb-4 pl-[60px]">
                  <div className="text-xs text-mute">
                    From <span className="text-soft">{e.source}</span> via <span className="font-mono">{e.tool}</span> at {clock(e.collected_at)}
                    {e.synthetic && ' · demo data'}
                  </div>
                  <JsonView value={e.data} />
                </div>
              </Collapsible>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

const CHECK = {
  PENDING: { tone: 'gray', text: 'Scheduled' },
  RUNNING: { tone: 'violet', text: 'Checking…' },
  RECOVERED: { tone: 'green', text: 'Recovered' },
  NOT_RECOVERED: { tone: 'red', text: 'Not recovered yet' },
  INCONCLUSIVE: { tone: 'amber', text: 'Not enough data' },
  FAILED: { tone: 'red', text: 'Check failed' },
} as const;

function Verifications({ items }: { items: Verification[] }) {
  return (
    <Card>
      <CardHeader
        icon={<ShieldCheck className="h-4 w-4" />}
        title="Checking the fix"
        sub="After a fix, SENTINEL re-reads the same numbers (no AI involved) before it closes anything."
      />
      <div className="divide-y divide-line">
        {items.map((v) => (
          <div key={v.id} className="px-5 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Badge tone={CHECK[v.status].tone} dot>
                  {CHECK[v.status].text}
                </Badge>
                <span className="text-xs text-mute">check {v.attempt}</span>
              </div>
              <span className="text-[11px] text-mute">
                {v.completedAt ? timeAgo(v.completedAt) : `at ${clock(v.dueAt)}`}
              </span>
            </div>
            {v.summary && <p className="mt-1.5 text-[13px] text-soft">{v.summary}</p>}
          </div>
        ))}
      </div>
    </Card>
  );
}

