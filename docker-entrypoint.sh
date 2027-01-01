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

# Identifiants email + mot de passe des comptes démo (bases créées avant cette
# fonctionnalité). Idempotent : n'écrase jamais un mot de passe existant.
# Version bundlée (bcryptjs inline) — voir Dockerfile.
echo "[entrypoint] Synchronisation des identifiants démo..."
node /app/prisma/ensure-demo-auth.bundle.mjs \
  || echo "[entrypoint] WARNING: sync identifiants démo échouée"

# Rôle global « MEMBRE » pour les comptes créés hors Smart Cité (parents
# école, employés commerce) — élimine les « RESIDENT » fantômes. Idempotent,
# ne touche jamais un vrai résident (logement ou résidence rattachée).
echo "[entrypoint] Migration du rôle MEMBRE..."
node /app/prisma/ensure-membre-role.mjs \
  || echo "[entrypoint] WARNING: migration MEMBRE échouée"

# Contenu des 6 nouveaux modules pour les bases existantes (idempotent :
# n'insère que si les tables sont vides — jamais de doublon ni d'écrasement).
echo "[entrypoint] Bootstrap du contenu (maison, marketplace, communauté, sécurité, locations)..."
node /app/prisma/ensure-demo-content.bundle.mjs \
  || echo "[entrypoint] WARNING: bootstrap contenu échoué"

echo "[entrypoint] Starting SmartOne on port ${PORT}..."
exec node server.js
