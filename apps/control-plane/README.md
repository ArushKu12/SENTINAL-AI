# SENTINEL control plane

NestJS + Prisma service that receives Alertmanager webhooks, groups alerts into
incidents, queues investigations on the agent runtime, applies the policy engine,
runs approved fixes, verifies recovery and writes the audit log.

```bash
npm install
cp .env.example .env          # set DATABASE_URL (and DIRECT_URL for Neon)
npx prisma migrate deploy --config prisma7.config.ts
npx prisma generate --config prisma7.config.ts
npm run start:dev             # http://localhost:3000/api/v1
npm test
```

See the [root README](../../README.md) and [docs/configuration.md](../../docs/configuration.md)
for the full setup and every setting.
