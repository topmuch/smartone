/**
 * Test end-to-end du planificateur d'alertes Smart Business :
 * 1. Alerte ABSENCE à horaire + 15 min (« ⚠️ FATOU NIANG n'a pas pointé à … Absence ou retard ? »)
 * 2. Alerte BOUTIQUE NON OUVERTE à ouverture + 30 min (« 🚨 … n'est toujours pas ouverte »)
 * 3. Employé en PERMISSION → AUCUNE alerte (ni absence, ni boutique fermée si toute l'équipe est autorisée)
 * 4. Anti-doublon : flags alerteOuverture / alerteAbsence
 * Utilise une date synthétique (2027-01-04, lundi) : aucun scan ce jour-là.
 * Nettoyage complet en fin de run (notifications, statuts, indisponibilités).
 * Usage : DATABASE_URL=file:/home/z/my-project/db/custom.db bunx tsx scripts/test-alertes-business.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

const JOUR_SYNTHETIQUE = "2027-01-04"; // lundi — aucun scan, aucune statut à cette date

async function resetThrottle(orgId: string) {
  await db.sweepState.upsert({
    where: { key: `business-ouverture-${orgId}` },
    create: { key: `business-ouverture-${orgId}`, lastRun: new Date(Date.now() - 120_000) },
    update: { lastRun: new Date(Date.now() - 120_000) },
  });
}

async function notificationsOrg(orgId: string) {
  return db.notification.findMany({
    where: { user: { membresOrganisations: { some: { organisationId: orgId } } }, type: "BUSINESS" },
    select: { id: true, title: true, body: true },
  });
}

/** Nettoie les membres de test résiduels (runs plantés) qui recevraient des
 *  alertes et fausseraient les compteurs de notifications. */
async function purgeMembresTest(): Promise<void> {
  const patrons = await db.user.findMany({
    where: { name: { startsWith: "Patron Test " } },
    select: { id: true },
  });
  for (const p of patrons) {
    await db.notification.deleteMany({ where: { userId: p.id } });
    await db.membreOrganisation.deleteMany({ where: { userId: p.id } });
    await db.session.deleteMany({ where: { userId: p.id } });
    await db.user.delete({ where: { id: p.id } }).catch(() => undefined);
  }
}

async function main() {
  await purgeMembresTest();
  const org = await db.organisation.findFirstOrThrow({ where: { name: "Boutique Almadies Démo" } });
  const boutique = await db.unite.findFirstOrThrow({ where: { organisationId: org.id, type: "BOUTIQUE" } });
  const employe = await db.employe.findFirstOrThrow({
    where: { organisationId: org.id, active: true },
    include: { user: { select: { name: true } } },
  });
  const affectation = await db.affectationEmploye.findFirstOrThrow({ where: { employeId: employe.id } });

  console.log(`Org: ${org.name} | Boutique: ${boutique.name} | Employé: ${employe.user.name} | affectation ${affectation.startHour}h-${affectation.endHour}h jours ${affectation.days}`);

  // ── État initial propre : aucun scan le jour synthétique, flags à zéro, pas d'indisponibilité.
  await db.statutBoutiqueJour.deleteMany({ where: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } });
  await db.indisponibiliteEmploye.deleteMany({ where: { employeId: employe.id, date: JOUR_SYNTHETIQUE } });
  const avant = new Set((await notificationsOrg(org.id)).map((n) => n.id));

  // ─────────────────────────────────────────────────────────
  // TEST 1 — Alerte absence : horaire 8h + tolérance 15 → à 8h16 l'alerte part.
  // ─────────────────────────────────────────────────────────
  const now1 = new Date(`${JOUR_SYNTHETIQUE}T08:16:30.000Z`);
  await resetThrottle(org.id);
  const { sweepBusinessAlerts } = await import("../src/core/business");
  await sweepBusinessAlerts(now1);

  let apres = (await notificationsOrg(org.id)).filter((n) => !avant.has(n.id));
  const alertesAbsence = apres.filter((n) => n.title.includes("n'a pas pointé"));
  console.log("\nTEST 1 — Alerte absence à 8h16 :");
  for (const n of apres) console.log(`  📣 [${n.title}] ${n.body}`);
  if (alertesAbsence.length !== 1) throw new Error(`ÉCHEC : 1 alerte absence attendue, reçu ${alertesAbsence.length}`);
  const t = alertesAbsence[0]!.title;
  if (!t.startsWith("⚠️ ") || !t.includes("FATOU NIANG n'a pas pointé à Boutique Almadies")) {
    throw new Error(`ÉCHEC format message : « ${t} »`);
  }
  console.log("  ✅ Message exact : " + t + " | " + alertesAbsence[0]!.body);

  // Flag absence posé (tous les employés du jour vérifiés à 8h16) ?
  const statut1 = await db.statutBoutiqueJour.findUnique({ where: { uniteId_date: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } } });
  if (!statut1?.alerteAbsence) throw new Error("ÉCHEC : flag alerteAbsence non posé");
  console.log("  ✅ Anti-doublon : flag alerteAbsence=true");

  // ─────────────────────────────────────────────────────────
  // TEST 2 — Anti-doublon : re-run à 8h20 → AUCUNE nouvelle alerte.
  // ─────────────────────────────────────────────────────────
  await sweepBusinessAlerts(new Date(`${JOUR_SYNTHETIQUE}T08:20:00.000Z`));
  apres = (await notificationsOrg(org.id)).filter((n) => !avant.has(n.id));
  console.log("\nTEST 2 — Re-run à 8h20 (anti-doublon) :");
  if (apres.length !== 1) throw new Error(`ÉCHEC : aucune nouvelle alerte attendue, reçu ${apres.length - 1} nouvelle(s)`);
  console.log("  ✅ Aucun doublon");

  // ─────────────────────────────────────────────────────────
  // TEST 3 — Alerte boutique non ouverte : ouverture 8h + 30 → à 8h35.
  // ─────────────────────────────────────────────────────────
  await db.statutBoutiqueJour.update({ where: { id: statut1.id }, data: { alerteOuverture: false } });
  const avant3 = new Set((await notificationsOrg(org.id)).map((n) => n.id));
  await resetThrottle(org.id);
  await sweepBusinessAlerts(new Date(`${JOUR_SYNTHETIQUE}T08:35:00.000Z`));
  apres = (await notificationsOrg(org.id)).filter((n) => !avant3.has(n.id));
  const alertesOuverture = apres.filter((n) => n.title.includes("toujours pas ouverte"));
  console.log("\nTEST 3 — Alerte boutique non ouverte à 8h35 :");
  for (const n of apres) console.log(`  📣 [${n.title}] ${n.body}`);
  if (alertesOuverture.length !== 1) throw new Error(`ÉCHEC : 1 alerte ouverture attendue, reçu ${alertesOuverture.length}`);
  if (!alertesOuverture[0]!.title.startsWith("🚨 ") || !alertesOuverture[0]!.title.includes("Boutique Almadies n'est toujours pas ouverte")) {
    throw new Error(`ÉCHEC format : « ${alertesOuverture[0]!.title} »`);
  }
  console.log("  ✅ Message exact : " + alertesOuverture[0]!.title);
  const statut3 = await db.statutBoutiqueJour.findUniqueOrThrow({ where: { uniteId_date: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } } });
  if (!statut3.alerteOuverture) throw new Error("ÉCHEC : flag alerteOuverture non posé");
  console.log("  ✅ Anti-doublon : flag alerteOuverture=true");

  // ─────────────────────────────────────────────────────────
  // TEST 4 — Employé en PERMISSION : aucune alerte absence.
  // ─────────────────────────────────────────────────────────
  await db.statutBoutiqueJour.deleteMany({ where: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } });
  await db.indisponibiliteEmploye.create({
    data: { employeId: employe.id, date: JOUR_SYNTHETIQUE, type: "PERMISSION", note: "Test automatique", createdByUserId: employe.userId },
  });
  const avant4 = new Set((await notificationsOrg(org.id)).map((n) => n.id));
  await resetThrottle(org.id);
  await sweepBusinessAlerts(new Date(`${JOUR_SYNTHETIQUE}T08:35:00.000Z`));
  apres = (await notificationsOrg(org.id)).filter((n) => !avant4.has(n.id));
  console.log("\nTEST 4 — Employé en PERMISSION déclarée :");
  if (apres.length !== 0) throw new Error(`ÉCHEC : aucune alerte attendue, reçu ${apres.length}`);
  console.log("  ✅ Aucune alerte d'absence générée");
  const statut4 = await db.statutBoutiqueJour.findUnique({ where: { uniteId_date: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } } });
  if (statut4?.alerteAbsence) throw new Error("ÉCHEC : flag alerteAbsence posé alors que l'employé est en permission");
  if (statut4?.alerteOuverture) throw new Error("ÉCHEC : alerte ouverture générée alors que TOUTE l'équipe est en permission");
  console.log("  ✅ Boutique non signalée non-ouverte (équipe entière autorisée)");

  // ─────────────────────────────────────────────────────────
  // TEST 5 — Autres types (CONGE / MALADIE / FERIE) : même effet.
  // ─────────────────────────────────────────────────────────
  for (const type of ["CONGE", "MALADIE", "FERIE"]) {
    await db.statutBoutiqueJour.deleteMany({ where: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } });
    await db.indisponibiliteEmploye.updateMany({ where: { employeId: employe.id, date: JOUR_SYNTHETIQUE }, data: { type } });
    const avant5 = new Set((await notificationsOrg(org.id)).map((n) => n.id));
    await resetThrottle(org.id);
    await sweepBusinessAlerts(new Date(`${JOUR_SYNTHETIQUE}T09:00:00.000Z`));
    apres = (await notificationsOrg(org.id)).filter((n) => !avant5.has(n.id));
    if (apres.length !== 0) throw new Error(`ÉCHEC type ${type} : alertes générées ${apres.length}`);
    console.log(`  ✅ Type ${type} : aucune alerte`);
  }

  // ── Nettoyage complet ────────────────────────────────────
  await purgeMembresTest();
  await db.statutBoutiqueJour.deleteMany({ where: { uniteId: boutique.id, date: JOUR_SYNTHETIQUE } });
  await db.indisponibiliteEmploye.deleteMany({ where: { employeId: employe.id, date: JOUR_SYNTHETIQUE } });
  const apresNettoyage = (await notificationsOrg(org.id)).filter((n) => !avant.has(n.id));
  await db.notification.deleteMany({ where: { id: { in: apresNettoyage.map((n) => n.id) } } });
  // Remet le throttle réel à l'heure du serveur (les tests écrivent lastRun = date synthétique).
  await db.sweepState.upsert({
    where: { key: `business-ouverture-${org.id}` },
    create: { key: `business-ouverture-${org.id}`, lastRun: new Date() },
    update: { lastRun: new Date() },
  });
  await db.$disconnect();
  console.log("\n🧹 Nettoyage effectué (notifications, statuts, indisponibilités, SweepState). TOUS LES TESTS PASSENT ✅");
}

main().catch(async (e) => {
  console.error("\n❌ " + (e as Error).message);
  await db.$disconnect();
  process.exit(1);
});
