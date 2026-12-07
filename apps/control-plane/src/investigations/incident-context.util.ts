/**
 * Build the context the agent receives. It must carry enough to target the
 * right workload (service + namespace) without dumping every raw payload.
 */
interface AlertLike {
  alertName: string;
  status: string;
  startsAt: Date;
  payload: unknown;
}

interface IncidentLike {
  id: string;
  incidentKey: string;
  title: string;
  description: string | null;
  service: string;
  environment: string;
  severity: string;
  status: string;
  startedAt: Date;
  alerts: AlertLike[];
  incidentEvents: { eventType: string; message: string; createdAt: Date }[];
}

const CONTEXT_LABELS = ['namespace', 'cluster', 'pod', 'container', 'deployment', 'job', 'instance', 'severity'];

export function buildIncidentContext(incident: IncidentLike): Record<string, unknown> {
  const alerts = incident.alerts.map((a) => {
    const p = (a.payload ?? {}) as { labels?: Record<string, string>; annotations?: Record<string, string> };
    const labels = p.labels ?? {};
    return {
      name: a.alertName,
      status: a.status,
      startsAt: a.startsAt.toISOString(),
      labels: Object.fromEntries(CONTEXT_LABELS.filter((k) => labels[k]).map((k) => [k, labels[k]])),
      summary: p.annotations?.summary,
      description: p.annotations?.description,
    };
  });

  const namespace = alerts.find((a) => a.labels.namespace)?.labels.namespace ?? 'default';
  const cluster = alerts.find((a) => a.labels.cluster)?.labels.cluster;

  return {
    incidentKey: incident.incidentKey,
    title: incident.title,
    description: incident.description,
    service: incident.service,
    namespace,
    ...(cluster ? { cluster } : {}),
    environment: incident.environment,
    severity: incident.severity,
    status: incident.status,
    startedAt: incident.startedAt.toISOString(),
    alerts,
    timeline: incident.incidentEvents
      .filter((e) => !e.eventType.startsWith('INVESTIGATION_'))
      .slice(0, 10)
      .map((e) => ({ at: e.createdAt.toISOString(), type: e.eventType, message: e.message })),
  };
}
