import { randomUUID } from 'node:crypto';

export function generateIncidentKey(): string {
  return `INC-${new Date().getFullYear()}-${randomUUID()
    .slice(0, 8)
    .toUpperCase()}`;
}