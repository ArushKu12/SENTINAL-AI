# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npx prisma generate --config prisma7.config.ts && npm run build

FROM node:24-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
# node_modules keeps the prisma CLI so the container can apply migrations on start.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma7.config.ts /app/package.json ./
USER node
EXPOSE 3000
# Migrations are additive and idempotent; `migrate deploy` only applies pending ones.
CMD ["sh", "-c", "npx prisma migrate deploy --config prisma7.config.ts && exec node dist/main"]
