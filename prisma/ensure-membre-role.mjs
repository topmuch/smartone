// ─────────────────────────────────────────────────────────────
// Migration idempotente : rôle global « MEMBRE » pour les comptes créés hors
// Smart Cité (parents école, employés commerce, responsables d'organisation).
// Ces comptes portaient le rôle « RESIDENT » par défaut sans avoir aucun lien
// avec une résidence — le « RESIDENT fantôme » qui prêtait à confusion dans
// le back-office et créait un faux contexte Smart Cité dans le routage.
// Critères stricts (jamais d'écrasement d'un vrai résident) :
//   - rôle actuel = RESIDENT ;
//   - aucune appartenance logement (LogementMember) ;
//   - aucune résidence rattachée (residenceId — staff cité).
// Un MEMBRE qui rejoint ensuite une résidence récupère le contexte Smart Cité
// (contexts.ts) et passe partout où RESIDENT est requis (lib/auth).
// ─────────────────────────────────────────────────────────────
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const candidats = await db.user.findMany({
    where: { role: "RESIDENT", residenceId: null, memberships: { none: {} } },
    select: { id: true, email: true, phone: true },
  });
  if (candidats.length === 0) {
    console.log("[membre-role] Aucun RESIDENT fantôme — rien à faire.");
    return;
  }
  for (const u of candidats) {
    await db.user.update({ where: { id: u.id }, data: { role: "MEMBRE" } });
    console.log(`[membre-role] ${u.email ?? u.phone} → MEMBRE`);
  }
  console.log(`[membre-role] ${candidats.length} compte(s) migré(s) vers MEMBRE.`);
}

main()
  .catch((e) => {
    console.error("[membre-role] Échec (non bloquant):", e);
    process.exitCode = 0; // best-effort : ne bloque jamais le démarrage
  })
  .finally(() => db.$disconnect());
