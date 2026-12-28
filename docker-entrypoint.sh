#!/bin/sh
set -e

mkdir -p /app/data

# Seed on first boot only (fresh volume)
if [ ! -f /app/data/smartone.db ]; then
  echo "[entrypoint] No database found - seeding demo data..."
  cp /app/app-defaults/seed.db /app/data/smartone.db
fi

# Sync Prisma schema with the existing database (additive changes only)
echo "[entrypoint] Syncing Prisma schema..."
node /app/node_modules/prisma/build/index.js db push --skip-generate --schema /app/prisma/schema.prisma \
  || echo "[entrypoint] WARNING: schema sync skipped (needs --accept-data-loss or failed)"

echo "[entrypoint] Starting SmartOne on port ${PORT}..."
exec node server.js
