#!/bin/sh
set -e

mkdir -p /app/data

# Seed on first boot only (fresh volume)
if [ ! -f /app/data/smartone.db ]; then
  echo "[entrypoint] No database found - seeding demo data..."
  cp /app/app-defaults/seed.db /app/data/smartone.db
fi

# Sync du schéma : SQL idempotent (crée les nouvelles tables sans toucher aux données)
echo "[entrypoint] Application du schéma..."
node --experimental-sqlite /app/prisma/apply-schema.mjs \
  || echo "[entrypoint] WARNING: sync schéma échouée"

echo "[entrypoint] Starting SmartOne on port ${PORT}..."
exec node server.js
