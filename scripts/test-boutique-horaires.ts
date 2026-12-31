// ─────────────────────────────────────────────────────────────
// Test E2E — Horaires d'ouverture boutique (Smart Business)
// Vérifie : PATCH horaires par le patron, blocage du scan hors
// horaires (BYOD + pointeuse QR rotatif), marge de sortie 30 min,
// jour de fermeture hebdomadaire, retour scan 24h/24.
// Run : bun scripts/test-boutique-horaires.ts   (dev server :3000 requis)
// ─────────────────────────────────────────────────────────────
import { createHmac } from "crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const prisma = new PrismaClient();
const RUN = Date.now();
const SELFIE =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAX/2gAIAQEAAD8A0s8g/9k==";

// ── Utilitaires ──────────────────────────────────────────────
const JOUR_NOMS: Record<number, string> = { 1: "lundi", 2: "mardi", 3: "mercredi", 4: "jeudi", 5: "vendredi", 6: "samedi", 7: "dimanche" };

function totpAt(secretHex: string, timeMs = Date.now()): string {
  const counter = Math.floor(timeMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", Buffer.from(secretHex, "hex")).update(buf).digest();
  const last = mac[mac.length - 1]!;
  const idx = last & 0x0f;
  const bin = ((mac[idx]! & 0x7f) << 24) | ((mac[idx + 1]! & 0xff) << 16) | ((mac[idx + 2]! & 0xff) << 8) | (mac[idx + 3]! & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

function semaine(open: number, close: number): Record<string, { openHour: number; closeHour: number }> {
  const out: Record<string, { openHour: number; closeHour: number }> = {};
  for (let js = 1; js <= 7; js++) out[String(js)] = { openHour: open, closeHour: close };
  return out;
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  if (!res.ok) throw new Error(`login ${email} échoué: ${JSON.stringify(json)}`);
  const cookies = res.headers.getSetCookie?.() ?? [];
  const pairs = cookies.map((c) => c.split(";")[0]!);
  return pairs.join("; ");
}

// ── Résultats ────────────────────────────────────────────────
const results: { label: string; ok: boolean; info?: string }[] = [];
function check(label: string, ok: boolean, info?: string) {
  results.push({ label, ok, info });
  console.log(`${ok ? "PASS" : "FAIL"} — ${label}${info ? ` → ${info}` : ""}`);
}

async function main() {
  const now = new Date();
  const nowH = now.getUTCHours(); // Dakar = UTC
  const nowMin = nowH * 60 + now.getUTCMinutes();
  const todayJs = now.getUTCDay() === 0 ? 7 : now.getUTCDay();
  console.log(`Heure locale Dakar : ${String(nowH).padStart(2, "0")}h${String(now.getUTCMinutes()).padStart(2, "0")} — jour ${JOUR_NOMS[todayJs]}`);

  // ── Nettoyage d'un éventuel run précédent ─────────────────
  const old = await prisma.organisation.findFirst({ where: { name: { startsWith: "Test Boutique Horaires" } } });
  if (old) {
    const oldUserIds = (await prisma.user.findMany({ where: { email: { contains: "@horaires-test.sn" } }, select: { id: true } })).map((u) => u.id);
    await prisma.scans.deleteMany({ where: { organisationId: old.id } });
    await prisma.affectationEmploye.deleteMany({ where: { employe: { organisationId: old.id } } });
    await prisma.employe.deleteMany({ where: { organisationId: old.id } });
    await prisma.unite.deleteMany({ where: { organisationId: old.id } });
    await prisma.membreOrganisation.deleteMany({ where: { organisationId: old.id } });
    await prisma.session.deleteMany({ where: { userId: { in: oldUserIds } } });
    await prisma.notification.deleteMany({ where: { userId: { in: oldUserIds } } });
    await prisma.user.deleteMany({ where: { email: { contains: "@horaires-test.sn" } } });
    await prisma.organisation.delete({ where: { id: old.id } });
  }

  // ── Données de test ───────────────────────────────────────
  const hash = bcrypt.hashSync("test1234", 10);
  const org = await prisma.organisation.create({
    data: { name: `Test Boutique Horaires ${RUN}`, type: "BUSINESS", status: "ACTIVE" },
  });
  const patron = await prisma.user.create({
    data: { phone: `+22177${String(RUN).slice(-8)}`, name: "Patron Test", email: `patron-${RUN}@horaires-test.sn`, passwordHash: hash, role: "RESIDENT", civility: "MR" },
  });
  const empUser = await prisma.user.create({
    data: { phone: `+22178${String(RUN).slice(-8)}`, name: "Awa Diop", email: `employe-${RUN}@horaires-test.sn`, passwordHash: hash, role: "RESIDENT", civility: "MME" },
  });
  await prisma.membreOrganisation.create({ data: { organisationId: org.id, userId: patron.id, role: "PATRON", status: "ACTIVE" } });
  await prisma.membreOrganisation.create({ data: { organisationId: org.id, userId: empUser.id, role: "EMPLOYE", status: "ACTIVE" } });
  const employe = await prisma.employe.create({
    data: { organisationId: org.id, userId: empUser.id, poste: "Vendeuse", totpSecret: "aabbccdd00112233aabbccdd00112233", active: true },
  });
  const boutique = await prisma.unite.create({
    data: { organisationId: org.id, type: "BOUTIQUE", name: "Boutique Sandaga", code: `BQE-T${String(RUN).slice(-4)}`, details: JSON.stringify({ lat: null, lng: null, rayonM: 50, horaireParJour: {}, joursFermes: [] }) },
  });
  await prisma.affectationEmploye.create({ data: { employeId: employe.id, uniteId: boutique.id, days: "1,2,3,4,5,6,7", startHour: 8, endHour: 20 } });

  const patronCookie = await login(patron.email!, "test1234");
  const empCookie = await login(empUser.email!, "test1234");
  console.log("Sessions OK (patron + employé)\n");

  // ── API helpers ───────────────────────────────────────────
  async function patchHoraires(horaireParJour: unknown, joursFermes: number[]) {
    const res = await fetch(`${BASE}/api/business/boutiques?orgId=${org.id}`, {
      method: "PATCH",
      headers: { Cookie: patronCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ id: boutique.id, horaireParJour, joursFermes }),
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as { error?: string; boutique?: { updated?: boolean } } | null };
  }

  async function pointer() {
    const res = await fetch(`${BASE}/api/business/pointage?orgId=${org.id}`, {
      method: "POST",
      headers: { Cookie: empCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: org.id, uniteId: boutique.id, selfie: SELFIE }),
    });
    return (await res.json().catch(() => null)) as
      | { status: "ACCEPTED"; direction: string; heure: string; retardMinutes: number | null; personne?: { nom: string } }
      | { status: "REFUSED"; reasonCode: string; reason: string }
      | { error: string }
      | null;
  }

  async function pointeuse() {
    const code = `EMP-${employe.id}-${totpAt(employe.totpSecret)}`;
    const res = await fetch(`${BASE}/api/business/scan-rotatif`, {
      method: "POST",
      headers: { Cookie: patronCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: org.id, uniteId: boutique.id, code, selfie: SELFIE }),
    });
    return (await res.json().catch(() => null)) as
      | { status: "ACCEPTED"; direction: string }
      | { status: "REFUSED"; reasonCode: string; reason: string }
      | { error: string }
      | null;
  }

  async function getBoutiques() {
    const res = await fetch(`${BASE}/api/business/boutiques?orgId=${org.id}`, { headers: { Cookie: patronCookie } });
    return (await res.json().catch(() => null)) as { boutiques?: { id: string; horaireParJour?: Record<string, { openHour: number; closeHour: number }>; joursFermes?: number[]; statutJour?: { statut: string } | null }[] } | null;
  }

  // ── 0. GET boutiques : nouveaux champs présents ──────────
  let gb = await getBoutiques();
  const row0 = gb?.boutiques?.find((b) => b.id === boutique.id);
  check("GET boutiques renvoie horaireParJour + joursFermes", Boolean(row0?.joursFermes !== undefined && row0?.horaireParJour !== undefined), JSON.stringify({ horaireParJour: row0?.horaireParJour, joursFermes: row0?.joursFermes }));

  // ── 1. AVANT l'ouverture : scan employé refusé ───────────
  const openH = nowH + 2;
  const closeH = nowH + 3;
  let scenarioA = false;
  if (closeH <= 24) {
    await patchHoraires(semaine(openH, closeH), []);
    const r = await pointer();
    const ref = r as { status?: string; reasonCode?: string; reason?: string };
    scenarioA = ref?.status === "REFUSED" && ref.reasonCode === "BOUTIQUE_FERMEE" && /ouvre à/.test(ref.reason ?? "");
    check("Scan AVANT l'ouverture → REFUSED « Boutique fermée — ouvre à HHh »", scenarioA, ref?.reason);
  } else {
    console.log(`SKIP — scénario avant-ouverture impossible à ${nowH}h (fermeture > 24h)`);
    results.push({ label: "(skip) avant ouverture", ok: true });
  }

  // ── 2. DANS les horaires : ENTRY accepté ─────────────────
  await patchHoraires(semaine(0, 24), []);
  const r2 = (await pointer()) as { status?: string; direction?: string; heure?: string; personne?: { nom: string } };
  check("Scan DANS les horaires → ACCEPTED ENTRY", r2?.status === "ACCEPTED" && r2?.direction === "ENTRY", `direction=${r2?.direction} heure=${r2?.heure}`);

  // ── 3. APRÈS la fermeture : EXIT accepté (marge 30 min) ──
  let scenarioC = false;
  if (nowH >= 1) {
    await patchHoraires(semaine(0, nowH), []);
    const r3 = (await pointer()) as { status?: string; direction?: string };
    scenarioC = r3?.status === "ACCEPTED" && r3?.direction === "EXIT";
    check("SORTIE après fermeture (marge 30 min) → ACCEPTED EXIT", scenarioC, `direction=${r3?.direction}`);

    // ── 3 bis. APRÈS la fermeture : ENTRY refusé ───────────
    const r4 = (await pointer()) as { status?: string; reasonCode?: string; reason?: string };
    check(
      "ENTRÉE après fermeture → REFUSED « Boutique fermée — a fermé à HHh »",
      r4?.status === "REFUSED" && r4?.reasonCode === "BOUTIQUE_FERMEE" && /a fermé à/.test(r4?.reason ?? ""),
      r4?.reason
    );
  } else {
    console.log("SKIP — scénario après-fermeture impossible à 00hxx");
    results.push({ label: "(skip) après fermeture", ok: true });
  }

  // ── 4. Jour de fermeture hebdomadaire : tout refusé ──────
  await patchHoraires(semaine(0, 24), [todayJs]);
  const r5 = (await pointer()) as { status?: string; reasonCode?: string; reason?: string };
  check(
    `Jour fermé (${JOUR_NOMS[todayJs]}) → REFUSED « fermée le ${JOUR_NOMS[todayJs]} »`,
    r5?.status === "REFUSED" && r5?.reasonCode === "BOUTIQUE_FERMEE" && new RegExp(`fermée le ${JOUR_NOMS[todayJs]}`).test(r5?.reason ?? ""),
    r5?.reason
  );

  // ── 5. Pointeuse (QR rotatif) : aussi bloquée hors horaires ─
  if (scenarioA || closeH <= 24) {
    await patchHoraires(semaine(Math.min(openH, 23), Math.min(closeH, 24)), []);
    const rp = (await pointeuse()) as { status?: string; reasonCode?: string; reason?: string };
    check("POINTEUSE (QR rotatif) hors horaires → REFUSED BOUTIQUE_FERMEE", rp?.status === "REFUSED" && rp?.reasonCode === "BOUTIQUE_FERMEE", rp?.reason ?? (rp ? JSON.stringify(rp).slice(0, 120) : "réponse vide"));
  }

  // ── 6. Sans horaires (réinitialisé) : scan 24h/24 ────────
  await patchHoraires({}, []);
  const r6 = (await pointer()) as { status?: string; direction?: string };
  check("Horaires supprimés → scan 24h/24 ACCEPTED", r6?.status === "ACCEPTED", `direction=${r6?.direction}`);

  // ── 7. Statut boutique OUVERTE après premier pointage ────
  gb = await getBoutiques();
  const row7 = gb?.boutiques?.find((b) => b.id === boutique.id);
  check("Statut boutique du jour = OUVERTE après entrée", row7?.statutJour?.statut === "OUVERTE", `statut=${row7?.statutJour?.statut}`);

  // ── 8. Journal : refus BOUTIQUE_FERMEE enregistrés ───────
  const au = new Date().toISOString().slice(0, 10);
  const jres = await fetch(`${BASE}/api/business/journal?orgId=${org.id}&uniteId=${boutique.id}&du=${au}&au=${au}&limit=100`, { headers: { Cookie: patronCookie } });
  const jj = (await jres.json().catch(() => null)) as { scans?: { reason: string | null; result: string }[] } | null;
  const nbFermee = jj?.scans?.filter((s) => s.reason === "BOUTIQUE_FERMEE" && s.result === "REFUSED").length ?? 0;
  check("Journal anti-triche contient des refus BOUTIQUE_FERMEE", nbFermee >= 2, `${nbFermee} refus journalisés`);

  // ── Bilan ────────────────────────────────────────────────
  const fails = results.filter((r) => !r.ok);
  console.log(`\n=== BILAN : ${results.length - fails.length}/${results.length} PASS ===`);
  if (fails.length > 0) process.exitCode = 1;

  // ── Nettoyage final ──────────────────────────────────────
  await prisma.scans.deleteMany({ where: { organisationId: org.id } });
  await prisma.statutBoutiqueJour.deleteMany({ where: { uniteId: boutique.id } });
  await prisma.affectationEmploye.deleteMany({ where: { employeId: employe.id } });
  await prisma.employe.delete({ where: { id: employe.id } });
  await prisma.unite.delete({ where: { id: boutique.id } });
  await prisma.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
  await prisma.session.deleteMany({ where: { userId: { in: [patron.id, empUser.id] } } });
  await prisma.notification.deleteMany({ where: { userId: { in: [patron.id, empUser.id] } } });
  await prisma.user.delete({ where: { id: patron.id } });
  await prisma.user.delete({ where: { id: empUser.id } });
  await prisma.organisation.delete({ where: { id: org.id } });
  console.log("Nettoyage terminé (données de test supprimées).");
}

main()
  .catch((e) => {
    console.error("ERREUR :", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
