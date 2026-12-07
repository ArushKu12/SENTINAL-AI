# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.29-alpine
COPY docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker/40-sentinel-config.sh /docker-entrypoint.d/40-sentinel-config.sh
COPY --from=build /app/dist /usr/share/nginx/html
RUN chmod +x /docker-entrypoint.d/40-sentinel-config.sh
# nginx proxies /api to the control plane, so the browser talks to one origin.
ENV CONTROL_PLANE_URL=http://control-plane:3000 SENTINEL_PUBLIC_API_URL=""
EXPOSE 80
