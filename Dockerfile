# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g bun@1.2.21 && bun --version

FROM base AS builder
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma ./prisma
RUN bun install --frozen-lockfile
COPY . .
RUN bunx prisma generate
RUN node node_modules/next/dist/bin/next build
# Bundle du script de sync identifiants démo : bcryptjs n'est pas tracé par
# Next standalone (l'API l'inline dans ses bundles), donc un require direct
# échouerait dans le conteneur runner. On l'inline ici, @prisma/client reste
# externe (présent dans le node_modules du standalone).
RUN bun build prisma/ensure-demo-auth.mjs --target=node --external=@prisma/client --outfile=prisma/ensure-demo-auth.bundle.mjs
# Bundle du bootstrap de contenu des modules (idempotent, bases existantes incluses)
RUN bun build prisma/ensure-demo-content.mjs --target=node --external=@prisma/client --outfile=prisma/ensure-demo-content.bundle.mjs
# Script SQL idempotent (CREATE ... IF NOT EXISTS) pour la sync au démarrage
RUN bunx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script \
  | sed -E 's/^CREATE TABLE "/CREATE TABLE IF NOT EXISTS "/; s/^CREATE UNIQUE INDEX "/CREATE UNIQUE INDEX IF NOT EXISTS "/; s/^CREATE INDEX "/CREATE INDEX IF NOT EXISTS "/' > prisma/schema.sql

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_URL=file:/app/data/smartone.db
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/app-defaults ./app-defaults
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && mkdir -p /app/data
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
