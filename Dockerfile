# SmartOne — Résidences connectées (Next.js 16 + Prisma/SQLite)
# Déploiement Coolify : build_pack = dockerfile

FROM node:22-slim

# OpenSSL requis par Prisma sur Debian
RUN apt-get update -y \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dépendances (cache Docker tant que package.json ne change pas)
COPY package.json ./
RUN npm install

# Sources
COPY . .

# Client Prisma + build Next.js + compilation du seed en JS
RUN npx prisma generate \
    && npm run build \
    && npx tsc prisma/seed.ts --outDir /app/prisma/dist --module commonjs --target es2020 --esModuleInterop --skipLibCheck --moduleResolution node

# Base SQLite dans le volume persistant Coolify
RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_URL=file:/app/data/smartone.db

EXPOSE 3000

# 1) Schéma Prisma à jour  2) seed uniquement si la base est vide  3) serveur Next
CMD ["sh", "-c", "npx prisma db push --skip-generate && node prisma/seed-runner.cjs && npm run start"]
