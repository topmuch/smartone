/**
 * Test E2E — Bloc 1 règles 14 à 19 (Smart School).
 * Exécution : bun scripts/test-school-rules.mjs
 * Prérequis : serveur dev sur :3000, DB de dev vide côté école.
 * Nettoyage automatique à la fin (données "Test Règles").
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://127.0.0.1:3000";
const IMG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const SUF = Math.random().toString(16).slice(2, 8);
const DIG = String(Math.floor(Math.random() * 10)); // suffixe numérique pour les téléphones
let pass = 0;
let fail = 0;
function check(label, cond, extra = "") {
  if (cond) {
    pass++;
    console.log(`  OK  ${label}`);
  } else {
    fail++;
    console.log(`  ECHEC  ${label} ${extra}`);
  }
}

/** Connexion email + mot de passe → cookie de session. */
async function login(email, password) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => null);
  const setCookie = res.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0];
  if (!cookie || !res.ok) {
    throw new Error(`Connexion impossible pour ${email} : ${res.status} ${JSON.stringify(json)}`);
  }
  return cookie;
}

async function api(cookie, path, method = "GET", body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function main() {
  // ── Nettoyage préalable (données de tests précédentes) ──
  const old = await db.organisation.findMany({ where: { name: { startsWith: "École Règles " } } });
  for (const org of old) {
    const eleves = await db.eleve.findMany({ where: { organisationId: org.id } });
    for (const e of eleves) {
      await db.scans.deleteMany({ where: { sujetId: e.id } });
      await db.personneAutorisee.deleteMany({ where: { eleveId: e.id } });
      await db.tuteur.deleteMany({ where: { eleveId: e.id } });
      await db.declarationAbsence.deleteMany({ where: { eleveId: e.id } });
      await db.alerteNonArrive.deleteMany({ where: { eleveId: e.id } });
    }
    await db.eleve.deleteMany({ where: { organisationId: org.id } });
    await db.unite.deleteMany({ where: { organisationId: org.id } });
    await db.notification.deleteMany({ where: { user: { phone: { startsWith: "+2217710" } } } });
    await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
    await db.organisation.delete({ where: { id: org.id } });
  }
  await db.session.deleteMany({ where: { user: { phone: { startsWith: "+2217710" } } } });
  await db.notification.deleteMany({ where: { user: { phone: { startsWith: "+2217710" } } } });
  await db.user.deleteMany({ where: { phone: { startsWith: "+2217710" } } });

  console.log("── Règle 14 : réglages horaires ──");
  const { hashPassword } = await import("@/lib/passwords").catch(() => ({ hashPassword: null }));
  const { hashPassword: hashP } = hashPassword ? { hashPassword } : await import("src/lib/passwords.ts");
  const adminEmail = `admin.${SUF}@test.smartone`;
  await db.user.create({
    data: {
      phone: `+22177100000${DIG}`,
      email: adminEmail,
      name: "Admin Règles",
      role: "SUPERADMIN",
      passwordHash: await hashP("Ecole2026"),
    },
  });
  const adminCookie = await login(adminEmail, "Ecole2026");

  const dirPhone = "+22177100001" + DIG;
  const vigPhone = "+22177100002" + DIG;
  const parPhone = "+22177100003" + DIG;
  const empPhone = "+22177100004" + DIG;

  const rOrg = await api(adminCookie, "/api/core/organisations", "POST", {
    name: `École Règles ${SUF}`,
    type: "SCHOOL",
    neighborhood: "Mermoz",
    classes: ["CI-A", "CM2-B"],
    responsables: [
      { phone: dirPhone, name: "Directeur Règles", role: "DIRECTEUR" },
      { phone: vigPhone, name: "Vigile Règles", role: "GARDIEN" },
    ],
  });
  check("création école + responsables", rOrg.status === 200 && rOrg.json?.organisation?.id);
  const orgId = rOrg.json.organisation.id;

  const dirCreds = rOrg.json.membres.find((m) => m.role === "DIRECTEUR").credentials;
  const vigCreds = rOrg.json.membres.find((m) => m.role === "GARDIEN").credentials;
  const dirCookie = await login(dirCreds.login, dirCreds.password);
  const vigCookie = await login(vigCreds.login, vigCreds.password);

  // PATCH horaires (règle 14) — heure limite d'alerte : maintenant + 3 min (pour le sweep)
  const nowDakar = new Date(Date.now() - 2 * 60_000);
  const alertHH = String(nowDakar.getUTCHours()).padStart(2, "0");
  const alertMM = String(nowDakar.getUTCMinutes()).padStart(2, "0");
  const patch = await api(dirCookie, "/api/school/horaires", "PATCH", {
    orgId,
    debutClasse: "08:00",
    toleranceRetardMin: 15,
    heureLimiteAlerte: `${alertHH}:${alertMM}`,
    finClasse: "17:00",
  });
  check(
    "PATCH horaires → reglages renvoyés",
    patch.status === 200 &&
      patch.json?.reglages?.debutClasse === "08:00" &&
      patch.json?.reglages?.toleranceRetardMin === 15 &&
      patch.json?.reglages?.heureLimiteAlerte === `${alertHH}:${alertMM}` &&
      patch.json?.reglages?.finClasse === "17:00",
    JSON.stringify(patch.json)
  );
  const getH = await api(dirCookie, `/api/school/horaires?orgId=${orgId}`);
  check("GET horaires pré-rempli", getH.status === 200 && getH.json?.reglages?.toleranceRetardMin === 15);
  const patchVigile = await api(vigCookie, "/api/school/horaires", "PATCH", {
    orgId,
    debutClasse: "07:00",
    toleranceRetardMin: 5,
  });
  check("PATCH horaires refusé au vigile", patchVigile.status === 403 || patchVigile.status === 400);

  console.log("── Élèves + tuteur (compte) + personne autorisée ──");
  const classes = (await api(dirCookie, `/api/school/classes?orgId=${orgId}`)).json.classes;
  const classeId = classes[0].id;

  const rE1 = await api(dirCookie, "/api/school/eleves", "POST", {
    orgId,
    classeId,
    firstName: "Fatou",
    lastName: "Diop",
    sexe: "F",
    photoUrl: IMG,
    tuteurs: [{ name: "Astou DIOP", phone: parPhone, relation: "MERE", photoUrl: IMG, isPrimary: true }],
  });
  check("création élève 1 (Fatou)", (rE1.status === 200 || rE1.status === 201) && rE1.json?.eleve?.carteCode, JSON.stringify(rE1.json));
  const eleve1 = rE1.json.eleve;
  const tuteurId = rE1.json.eleve.tuteurs[0].id;

  const rE2 = await api(dirCookie, "/api/school/eleves", "POST", {
    orgId,
    classeId,
    firstName: "Moussa",
    lastName: "Ndiaye",
    sexe: "M",
    photoUrl: IMG,
    tuteurs: [{ name: "Awa NDIAYE", phone: "+22177100005" + DIG, relation: "PERE", photoUrl: IMG }],
  });
  const eleve2 = rE2.json.eleve;
  check("création élève 2 (Moussa)", (rE2.status === 200 || rE2.status === 201) && Boolean(eleve2?.id));

  const parEmail = `astou.${SUF}@test.smartone`;
  await db.user.create({
    data: {
      phone: parPhone,
      email: parEmail,
      name: "Astou DIOP",
      role: "RESIDENT",
      passwordHash: await hashP("Ecole2026"),
    },
  });
  const parCookie = await login(parEmail, "Ecole2026");
  // Parent de Moussa (2e élève) — compte créé pour le test de déclaration d'absence.
  const par2Phone = "+22177100005" + DIG;
  const par2Email = `awa2.${SUF}@test.smartone`;
  await db.user.create({
    data: {
      phone: par2Phone,
      email: par2Email,
      name: "Awa NDIAYE",
      role: "RESIDENT",
      passwordHash: await hashP("Ecole2026"),
    },
  });
  const par2Cookie = await login(par2Email, "Ecole2026");

  // Personne autorisée distincte du tuteur (règle 7/18) — insertion directe
  // (l'écran d'administration des personnes autorisées arrive au bloc 3).
  const personne = await db.personneAutorisee.create({
    data: {
      eleveId: eleve1.id,
      name: "Sokhna Fall",
      relation: "TANTE",
      phone: "+22177100999" + DIG,
      photoUrl: IMG,
    },
  });
  check("personne autorisée créée (tante)", Boolean(personne.id));

  console.log("── Règle 19 : alerte d'entrée avec heure exacte ──");
  // DEBUG : état de la liaison tuteur juste avant le scan
  const scanEntry = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: eleve1.carteCode,
    direction: "ENTRY",
    method: "MANUEL",
  });
  check(
    "entrée acceptée",
    scanEntry.status === 200 && scanEntry.json?.status === "ACCEPTED",
    JSON.stringify(scanEntry.json)
  );
  const notifsParent = await db.notification.findMany({
    where: { user: { phone: parPhone }, title: { contains: "est arrivé" } },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  check(
    "notification parent « ✅ … est arrivé(e) à l'école à HHhMM »",
    notifsParent.length === 1 && notifsParent[0].title.startsWith("✅ Fatou Diop est arrivé(e) à l'école à "),
    notifsParent[0]?.title ?? "aucune"
  );

  console.log("── Règles 15 : statut retard (entrée à une heure > début + tolérance) ──");
  const dash1 = await api(dirCookie, `/api/school/dashboard?orgId=${orgId}`);
  const fatou = dash1.json.classes.flatMap((c) => c.eleves).find((e) => e.firstName === "Fatou");
  check("statut RETARD calculé (17h > 8h00 + 15 min)", fatou?.statut === "RETARD", JSON.stringify(fatou));
  check("retardMin calculé (> 0)", (fatou?.retardMin ?? 0) > 0, `retardMin=${fatou?.retardMin}`);
  check("compteur enRetard = 1", dash1.json.compteurs.enRetard === 1, JSON.stringify(dash1.json.compteurs));

  console.log("── Règle 18 : sortie sécurisée ──");
  const scanExit = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: eleve1.carteCode,
    direction: "EXIT",
    method: "MANUEL",
  });
  check(
    "sortie → ATTENTE_TUTEUR",
    scanExit.json?.status === "ATTENTE_TUTEUR",
    JSON.stringify(scanExit.json)
  );
  const personnes = scanExit.json?.personnes ?? [];
  check(
    "liste fusionnée : 1 tuteur + 1 personne autorisée",
    personnes.length === 2 && personnes.some((p) => p.type === "TUTEUR") && personnes.some((p) => p.type === "AUTORISE"),
    JSON.stringify(personnes)
  );

  // Finalisation par la PERSONNE AUTORISÉE (AUT-)
  const scanAut = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: `AUT-${personne.id}`,
    eleveId: eleve1.id,
    direction: "EXIT",
    method: "MANUEL",
  });
  check(
    "finalisation AUT- acceptée",
    scanAut.json?.status === "ACCEPTED",
    JSON.stringify(scanAut.json)
  );
  const notifSortie = await db.notification.findMany({
    where: { user: { phone: parPhone }, title: { contains: "est sorti" } },
    orderBy: { createdAt: "desc" },
    take: 1,
  });
  check(
    "notification parent « 🔵 … récupérée par Sokhna Fall »",
    notifSortie.length === 1 && notifSortie[0].title.includes("récupéré(e) par Sokhna Fall"),
    notifSortie[0]?.title ?? "aucune"
  );
  const scanAutJ = await db.scans.findFirst({
    where: { sujetId: eleve1.id, direction: "EXIT", result: "ACCEPTED" },
    orderBy: { serverTime: "desc" },
  });
  const meta = JSON.parse(scanAutJ?.deviceMeta ?? "{}");
  check(
    "journal : heure + nom du récupérateur (deviceMeta AUTORISE)",
    meta.recupType === "AUTORISE" && meta.recupName === "Sokhna Fall",
    scanAutJ?.deviceMeta ?? "aucun"
  );

  console.log("── Règle 18 : alerte rouge (personne hors liste) ──");
  const entry2 = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: eleve2.carteCode,
    direction: "ENTRY",
    method: "MANUEL",
  });
  check("entrée élève 2 acceptée", entry2.json?.status === "ACCEPTED");
  const exit2 = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: eleve2.carteCode,
    direction: "EXIT",
    method: "MANUEL",
  });
  check("sortie élève 2 en attente", exit2.json?.status === "ATTENTE_TUTEUR");
  const alerte = await api(vigCookie, "/api/school/alerte-recuperateur", "POST", {
    orgId,
    eleveId: eleve2.id,
    nomDeclare: "Inconnu suspect",
  });
  check(
    "alerte rouge → REFUSED + message",
    alerte.status === 200 && alerte.json?.status === "REFUSED" && alerte.json?.reason?.includes("non autorisé"),
    JSON.stringify(alerte.json)
  );
  const scansRefuses = await db.scans.count({
    where: { sujetId: eleve2.id, result: "REFUSED", reason: "Récupération par une personne non autorisée" },
  });
  check("journal : sortie REFUSED journalisée", scansRefuses === 1);
  const notifAlerte = await db.notification.findMany({
    where: { title: { contains: "récupération non autorisée" } },
  });
  check(
    "directeur notifié de l'alerte (le parent de l'élève 2 n'a pas de compte → WhatsApp, non configuré en test)",
    notifAlerte.length >= 1,
    `${notifAlerte.length} notifications`
  );
  const sortiesEleve2 = await db.scans.count({ where: { sujetId: eleve2.id, direction: "EXIT", result: "ACCEPTED" } });
  check("sortie élève 2 TOUJOURS non validée", sortiesEleve2 === 0);

  console.log("── Règle 17 : absence justifiée ──");
  const today = new Date().toISOString().slice(0, 10);
  // Awa : jamais scannée, absence déclarée par la DIRECTRICE → JUSTIFIEE, pas d'alerte.
  const rE4 = await api(dirCookie, "/api/school/eleves", "POST", {
    orgId,
    classeId,
    firstName: "Awa",
    lastName: "Ba",
    sexe: "F",
    photoUrl: IMG,
    tuteurs: [{ name: "Mariama BA", phone: "+22177100007" + DIG, relation: "TUTEUR", photoUrl: IMG }],
  });
  const eleve4 = rE4.json.eleve;
  check("création élève 4 (Awa)", (rE4.status === 200 || rE4.status === 201) && Boolean(eleve4?.id));
  const rAbs = await api(par2Cookie, "/api/school/absences", "POST", {
    orgId,
    eleveId: eleve2.id,
    date: today,
    motif: "Test — absence déclarée par le parent",
  });
  const rAbsDir = await api(dirCookie, "/api/school/absences", "POST", {
    orgId,
    eleveId: eleve4.id,
    date: today,
    motif: "Malade — rendez-vous médical",
  });
  check(
    "déclaration d'absence (par le parent ET par le directeur) acceptée",
    rAbs.status === 200 && rAbsDir.status === 200,
    `${rAbs.status} ${rAbsDir.status}`
  );
  const dash2 = await api(dirCookie, `/api/school/dashboard?orgId=${orgId}`);
  const awa = dash2.json.classes.flatMap((c) => c.eleves).find((e) => e.firstName === "Awa" && e.lastName === "Ba");
  check(
    "statut élève absent déclarant = ABSENT + motif visible à l'école",
    awa?.statut === "ABSENT" && awa?.declareAbsence === true && (awa?.motifAbsence ?? "").includes("Malade"),
    JSON.stringify(awa)
  );

  console.log("── Règle 16 : alerte non-arrivée (sweep à l'heure limite) ──");
  // L'heure limite est passée de 2 min → on force le sweep (SweepState reset).
  await db.sweepState.deleteMany({ where: { key: `school-nonarrive-${orgId}` } });
  // Moussa : absence justifiée → NE DOIT PAS déclencher d'alerte. Adama (3e
  // élève, tuteur AVEC compte) doit déclencher l'alerte ⚠️ in-app + WhatsApp.
  await db.user.create({
    data: {
      phone: "+22177100006" + DIG,
      email: `mariama.${SUF}@test.smartone`,
      name: "Mariama BA",
      role: "RESIDENT",
      passwordHash: await hashP("Ecole2026"),
    },
  });
  const rE3 = await api(dirCookie, "/api/school/eleves", "POST", {
    orgId,
    classeId,
    firstName: "Adama",
    lastName: "Ba",
    sexe: "M",
    photoUrl: IMG,
    tuteurs: [{ name: "Mariama BA", phone: "+22177100006" + DIG, relation: "TUTEUR", photoUrl: IMG }],
  });
  const eleve3 = rE3.json.eleve;
  check("création élève 3 (Adama)", (rE3.status === 200 || rE3.status === 201) && Boolean(eleve3?.id));
  // Appel DIRECT du sweep école (le runSweep du dashboard est throttlé 60 s,
  // ce qui fausserait le test) — l'heure limite est déjà passée.
  const { sweepSchoolAlerts } = await import("../src/core/school.ts");
  await sweepSchoolAlerts(new Date());
  const dash3 = await api(dirCookie, `/api/school/dashboard?orgId=${orgId}`);
  const alertes = await db.alerteNonArrive.findMany({ where: { organisationId: orgId } });
  const adamaAlerte = alertes.find((a) => a.eleveId === eleve3.id);
  const awaAlerte = alertes.find((a) => a.eleveId === eleve4.id);
  check("alerte OUVERTE créée pour Adama (non arrivé)", adamaAlerte?.statut === "OUVERTE", JSON.stringify(alertes.length));
  check("aucune alerte pour Awa (absence justifiée — règle 17)", awaAlerte === undefined, JSON.stringify(alertes.length));
  const notifSweep = await db.notification.findMany({
    where: { title: { contains: "Adama" }, title: { contains: "arrivé" } },
  });
  // Le message ⚠️ part en in-app aux tuteurs AVEC compte, et en WhatsApp aux
  // autres (non configuré en test). Moussa (tuteur avec compte) prouve le format.
  check(
    "notification format règle 16 « ⚠️ [Nom], classe [Classe], n'est pas encore arrivé(e) à [heure] »",
    notifSweep.some((n) =>
      /⚠️ .+ .+, classe .+, n'est pas encore arrivé\(e\) à l'école à \d{1,2}h\d{2}\./.test(n.title)
    ),
    notifSweep.map((n) => n.title).join(" | ")
  );
  check("compteur alertes du jour ≥ 1", dash3.json.compteurs.alertes >= 1, JSON.stringify(dash3.json.compteurs));
  check(
    "invariant règle 16 : pas d'absent non-justifié sans alerte",
    dash3.json.classes
      .flatMap((c) => c.eleves)
      .filter((e) => e.statut === "ABSENT" && !e.declareAbsence)
      .length <= alertes.filter((a) => a.statut === "OUVERTE").length
  );

  console.log("── Règle 19 (encore) : levée d'alerte à l'arrivée ──");
  const entry3 = await api(vigCookie, "/api/school/scan", "POST", {
    orgId,
    code: eleve3.carteCode,
    direction: "ENTRY",
    method: "MANUEL",
  });
  const adamaApres = await db.alerteNonArrive.findUnique({
    where: { eleveId_date: { eleveId: eleve3.id, date: today } },
  });
  check("alerte levée après entrée (ARRIVEE)", entry3.json?.status === "ACCEPTED" && adamaApres?.statut === "ARRIVEE");

  // ── Nettoyage ──
  for (const e of [eleve1, eleve2, eleve3, eleve4]) {
    if (!e?.id) continue;
    await db.scans.deleteMany({ where: { sujetId: e.id } });
    await db.personneAutorisee.deleteMany({ where: { eleveId: e.id } });
    await db.tuteur.deleteMany({ where: { eleveId: e.id } });
    await db.declarationAbsence.deleteMany({ where: { eleveId: e.id } });
    await db.alerteNonArrive.deleteMany({ where: { eleveId: e.id } });
  }
  await db.eleve.deleteMany({ where: { organisationId: orgId } });
  await db.unite.deleteMany({ where: { organisationId: orgId } });
  await db.notification.deleteMany({ where: { user: { phone: { startsWith: "+2217710" } } } });
  await db.sweepState.deleteMany({ where: { key: `school-nonarrive-${orgId}` } });
  await db.membreOrganisation.deleteMany({ where: { organisationId: orgId } });
  await db.organisation.delete({ where: { id: orgId } });
  await db.session.deleteMany({ where: { user: { phone: { startsWith: "+2217710" } } } });
  await db.user.deleteMany({ where: { phone: { startsWith: "+2217710" } } });

  console.log(`\n═══ RÉSULTAT : ${pass} OK, ${fail} échec(s) ═══`);
  await db.$disconnect();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error("ERREUR SCRIPT:", e);
  await db.$disconnect();
  process.exit(1);
});
