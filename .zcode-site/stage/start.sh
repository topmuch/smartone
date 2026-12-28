#!/usr/bin/env bash
# ZCode Sites start.sh — SmartOne (Next.js standalone + Prisma/SQLite).
# Runs in the foreground on 0.0.0.0:3000.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export NODE_ENV=production
export PORT="${PORT:-3000}"
export HOST=0.0.0.0 HOSTNAME=0.0.0.0
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=768}"
export DATA_DIR="${DATA_DIR:-$PWD/data}"
mkdir -p "$DATA_DIR"

# SQLite lives in $DATA_DIR (writable, temporary). Seed it on first boot.
export DATABASE_URL="file:${DATA_DIR}/smartone.db"
if [ ! -f "${DATA_DIR}/smartone.db" ]; then
  cp ./app-defaults/seed.db "${DATA_DIR}/smartone.db"
fi

# ADJUST: Next.js standalone server entry.
exec node server.js
