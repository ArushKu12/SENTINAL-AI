#!/bin/sh
# Writes the dashboard's runtime config so one image works for any deployment.
# SENTINEL_PUBLIC_API_URL empty = same origin (/api proxied by nginx).
set -eu
cat > /usr/share/nginx/html/config.js <<CFG
window.__SENTINEL_CONFIG__ = { apiUrl: "${SENTINEL_PUBLIC_API_URL:-}" };
CFG
