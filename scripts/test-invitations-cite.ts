// ─────────────────────────────────────────────────────────────
// Test E2E — Invitations Smart Cité (17 points du bloc Invitations)
// Couvre : WhatsApp auto + code de secours, 1 entrée + 1 sortie,
// fenêtre stricte, révocation, technicien (appel résident), livreur
// (30 min max), lot Mode A / Mode B, compteur, seuil syndic, extend,
// revoke_all, DELETE restreint, page publique /i/<code>.
// Run : bun scripts/test-invitations-cite.ts   (dev server :3000 requis)
// ─────────────────────────────────────────────────────────────
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const prisma = new PrismaClient();
const RUN = Date.now();
const MDP = "Test2026!";

// ── Résultats ────────────────────────────────────────────────
const results: { label: string; ok: boolean; info?: string }[] = [];
function check(label: string, ok: boolean, info?: string) {
  results.push({ label, ok, info });
  console.log(`${ok ? "PASS" : "FAIL"} — ${label}${info ? ` → ${info}` : ""}`);
}

async function login(email: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: MDP }),
  });
  if (!res.ok) throw new Error(`login ${email} échoué: ${res.status} ${await res.text()}`);
  const cookies = res.headers.getSetCookie?.() ?? [];
  return cookies.map((c) => c.split(";")[0]!).join("; ");
}

async function api(path: string, token: string, body?: unknown, method = "POST") {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: res.status, json };
}

function demain(d: number): string {
  const dt = new Date(Date.now() + d * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

async function main() {
  // ── Nettoyage d'un run précédent ──────────────────────────
  const old = await prisma.residence.findFirst({ where: { name: { startsWith: "Rés Test Invitations" } } });
  if (old) await nettoyerResidence(old.id);

  // ── Données de test ───────────────────────────────────────
  const hash = bcrypt.hashSync(MDP, 10);
  const residence = await prisma.residence.create({
    data: { name: `Rés Test Invitations ${RUN}`, neighborhood: "Test", address: "Dakar", joinCode: `JOIN${RUN.toString(36).toUpperCase().slice(-6)}`, seuilInvites: 20 },
  });
  const logement = await prisma.logement.create({
    data: { residenceId: residence.id, name: "Villa 7", qrHouseCode: `MAISON-T${RUN.toString(36).toUpperCase().slice(-6)}`, ownerName: "Moussa Diop" },
  });
  const resident = await prisma.user.create({
    data: { phone: `+22177${String(RUN).slice(-8)}`, name: "Moussa Diop", email: `resident-${RUN}@inv-test.sn`, passwordHash: hash, role: "RESIDENT", civility: "MR" },
  });
  await prisma.logementMember.create({ data: { logementId: logement.id, userId: resident.id, type: "RESIDENT", isPrimary: true } });
  const guard = await prisma.user.create({
    data: { phone: `+22178${String(RUN).slice(-8)}`, name: "Vigile Test", email: `guard-${RUN}@inv-test.sn`, passwordHash: hash, role: "GUARD", residenceId: residence.id },
  });
  const syndic = await prisma.user.create({
    data: { phone: `+22179${String(RUN).slice(-8)}`, name: "Syndic Test", email: `syndic-${RUN}@inv-test.sn`, passwordHash: hash, role: "MANAGER", residenceId: residence.id },
  });

  const residentCookie = await login(resident.email!);
  const guardCookie = await login(guard.email!);
  const syndicCookie = await login(syndic.email!);
  console.log("Sessions OK (résident + vigile + syndic)\n");

  // ── 1. Invitation simple avec WhatsApp + code de secours ──
  const r1 = await api("/api/app/invitations", residentCookie, {
    type: "GUEST",
    guestName: "Aïssatou Ba",
    phone: "77 123 45 67",
    date: demain(0),
    timeStart: "00:00",
    timeEnd: "23:59",
    plate: "DK-1234-AB",
    persons: 3,
    vehicleAccess: true,
    note: "Apporte le gâteau",
  });
  const inv1 = (r1.json?.invitations as { id: string; qrCode: string; codeSecours: string | null; phone: string | null; whatsappStatus?: string; whatsappMessage?: string; persons: number; vehicleAccess: boolean; plate: string | null }[] | undefined)?.[0];
  const waMsg = r1.json?.whatsappMessage as string | undefined;
  if (r1.status !== 201) console.log("DEBUG POST:", r1.status, JSON.stringify(r1.json));
  check("POST invitation → 201 avec code de secours 6 chiffres", r1.status === 201 && /^\d{6}$/.test(inv1?.codeSecours ?? ""), `secours=${inv1?.codeSecours}`);
  check("Numéro normalisé avec indicatif +221", inv1?.phone === "+221771234567", `phone=${inv1?.phone}`);
  check(
    "Message WhatsApp au bon format (lien QR + code de secours)",
    typeof waMsg === "string" && waMsg.includes("Bonjour Aïssatou Ba, vous êtes invité(e) chez Moussa Diop") && waMsg.includes(`/i/${inv1.qrCode}`) && waMsg.includes(`Code de secours : ${inv1.codeSecours}`),
    inv1?.whatsappMessage?.slice(0, 110),
  );
  check("Champs plaque / personnes / véhicule enregistrés", inv1?.plate === "DK-1234-AB" && inv1?.persons === 3 && inv1?.vehicleAccess === true);
  console.log("MESSAGE WA:", waMsg);
  check("Statut WhatsApp SKIPPED (Twilio non configuré en dev) + lien wa.me", r1.json?.whatsappStatus === "SKIPPED" && typeof r1.json?.waMe === "string" && String(r1.json?.waMe).startsWith("https://wa.me/221"));

  // ── 2. Page publique /i/<code> ────────────────────────────
  const pageRes = await fetch(`${BASE}/i/${inv1?.qrCode}`);
  const pageHtml = await pageRes.text();
  check("Page publique /i/<code> → 200 avec QR + code de secours", pageRes.status === 200 && pageHtml.includes("Code de secours") && pageHtml.includes("Villa 7"), `HTTP ${pageRes.status}`);

  // ── 3. Scan ENTRÉE autorisé puis doublon refusé ──────────
  const s1 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv1?.qrCode}`, direction: "ENTRY" });
  const res1 = s1.json?.result as { status?: string; inviteMeta?: { plate?: string; persons?: number; vehicleAccess?: boolean; note?: string; guestPhone?: string | null } };
  check("Scan ENTRÉE (QR) → AUTHORIZED + méta vigile (plaque/personnes/véhicule/note)", res1?.status === "AUTHORIZED" && res1?.inviteMeta?.plate === "DK-1234-AB" && res1?.inviteMeta?.persons === 3 && res1?.inviteMeta?.vehicleAccess === true && res1?.inviteMeta?.note === "Apporte le gâteau");
  const s2 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv1?.qrCode}`, direction: "ENTRY" });
  const res2 = s2.json?.result as { status?: string; reason?: string };
  check("2e ENTRÉE → DENIED « entrée déjà enregistrée » (usage unique)", res2?.status === "DENIED" && /entrée déjà enregistrée/.test(res2?.reason ?? ""), res2?.reason);

  // ── 4. SORTIE autorisée puis épuisée ──────────────────────
  const s3 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv1?.qrCode}`, direction: "EXIT" });
  const res3 = s3.json?.result as { status?: string };
  check("SORTIE → AUTHORIZED (1 entrée + 1 sortie)", res3?.status === "AUTHORIZED");
  const s4 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv1?.qrCode}`, direction: "EXIT" });
  const res4 = s4.json?.result as { status?: string; reason?: string };
  check("2e SORTIE → DENIED « usage unique épuisé »", res4?.status === "DENIED" && /usage unique épuisé/.test(res4?.reason ?? ""), res4?.reason);
  const inv1Db = await prisma.invitation.findUnique({ where: { qrCode: inv1!.qrCode } });
  check("Historique en base : entryAt + exitAt horodatés", Boolean(inv1Db?.entryAt && inv1Db?.exitAt), `entrée=${inv1Db?.entryAt?.toTimeString().slice(0, 5)} sortie=${inv1Db?.exitAt?.toTimeString().slice(0, 5)}`);

  // ── 5. Fenêtre stricte : avant l'heure de début ───────────
  const r5 = await api("/api/app/invitations", residentCookie, { type: "GUEST", guestName: "Trop tôt", date: demain(2), timeStart: "18:00", timeEnd: "21:00" });
  const inv5 = (r5.json?.invitations as { qrCode: string; startAt: string }[] | undefined)?.[0];
  const s5 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv5?.qrCode}`, direction: "ENTRY" });
  const res5 = s5.json?.result as { status?: string; reason?: string };
  check("Scan AVANT l'heure de début → DENIED avec motif horaire", res5?.status === "DENIED" && /pas encore valide/.test(res5?.reason ?? ""), res5?.reason);

  // ── 6. Après l'heure de fin → EXPIRED ─────────────────────
  const hier = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const r6 = await api("/api/app/invitations", residentCookie, { type: "GUEST", guestName: "Trop tard", date: hier, timeStart: "10:00", timeEnd: "12:00" });
  const inv6 = (r6.json?.invitations as { qrCode: string }[] | undefined)?.[0];
  const s6 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv6?.qrCode}`, direction: "ENTRY" });
  const res6 = s6.json?.result as { status?: string; reason?: string };
  check("Scan APRÈS l'heure de fin → EXPIRED", res6?.status === "EXPIRED" && /expirée/.test(res6?.reason ?? ""), res6?.reason);

  // ── 7. Code de secours : mêmes règles que le QR ───────────
  const r7 = await api("/api/app/invitations", residentCookie, { type: "GUEST", guestName: "Sans smartphone", date: demain(0), timeStart: "00:00", timeEnd: "23:59" });
  const inv7 = (r7.json?.invitations as { qrCode: string; codeSecours: string | null }[] | undefined)?.[0];
  const s7 = await api("/api/guard/scan", guardCookie, { code: inv7?.codeSecours ?? "", direction: "ENTRY" });
  const res7 = s7.json?.result as { status?: string; inviteMeta?: { codeSecoursUsed?: boolean } };
  check("Code de secours 6 chiffres → ENTRÉE AUTHORIZED (flag codeSecoursUsed)", res7?.status === "AUTHORIZED" && res7?.inviteMeta?.codeSecoursUsed === true);
  const s7b = await api("/api/guard/scan", guardCookie, { code: inv7?.codeSecours ?? "", direction: "ENTRY" });
  const res7b = s7b.json?.result as { status?: string };
  check("Code de secours réutilisé → DENIED (usage unique)", res7b?.status === "DENIED");

  // ── 8. Révocation : « ❌ QR révoqué par le résident » + journal ──
  const r8 = await api("/api/app/invitations", residentCookie, { type: "GUEST", guestName: "À révoquer", date: demain(1), timeStart: "16:00", timeEnd: "20:00" });
  const inv8 = (r8.json?.invitations as { id: string; qrCode: string }[] | undefined)?.[0];
  const p8 = await api(`/api/app/invitations/${inv8?.id}`, residentCookie, { action: "revoke" }, "PATCH");
  check("PATCH revoke → 200", p8.status === 200);
  const s8 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv8?.qrCode}`, direction: "ENTRY" });
  const res8 = s8.json?.result as { status?: string; reason?: string };
  check("Scan QR révoqué → DENIED « ❌ QR révoqué par le résident »", res8?.status === "DENIED" && res8?.reason === "❌ QR révoqué par le résident", res8?.reason);
  const refusJournaux = await prisma.scan.count({ where: { invitationId: inv8?.id, result: "DENIED" } });
  check("Refus journalisé (preuve au journal)", refusJournaux >= 1, `${refusJournaux} ligne(s)`);
  const d8 = await api(`/api/app/invitations/${inv8?.id}`, residentCookie, undefined, "DELETE");
  check("DELETE d'une invitation révoquée → refusé (historique conservé)", d8.status === 400);

  // ── 9. Technicien : appel résident obligatoire ────────────
  const r9 = await api("/api/app/invitations", residentCookie, { type: "ARTISAN", guestName: "Modou Fall (plombier)", date: demain(0), timeStart: "00:00", timeEnd: "23:59" });
  const inv9 = (r9.json?.invitations as { qrCode: string }[] | undefined)?.[0];
  const s9 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${inv9?.qrCode}`, direction: "ENTRY" });
  const res9 = s9.json?.result as { status?: string; inviteMeta?: { requireCallResident?: boolean; hostPhone?: string | null; accessRule?: string } };
  check("Technicien → AUTHORIZED + « appeler le résident » + téléphone du résident", res9?.status === "AUTHORIZED" && res9?.inviteMeta?.requireCallResident === true && Boolean(res9?.inviteMeta?.hostPhone), res9?.inviteMeta?.accessRule?.slice(0, 60));

  // ── 10. Livreur : fenêtre ramenée à 30 min maximum ────────
  const r10 = await api("/api/app/invitations", residentCookie, { type: "DELIVERY", guestName: "Yango", date: demain(1), timeStart: "10:00", timeEnd: "15:00" });
  const inv10 = (r10.json?.invitations as { startAt: string; endAt: string }[] | undefined)?.[0];
  const dureeMin = inv10 ? (new Date(inv10.endAt).getTime() - new Date(inv10.startAt).getTime()) / 60000 : -1;
  check("Livreur : fenêtre demandée 5h → ramenée à 30 minutes maximum", r10.status === 201 && dureeMin === 30, `${dureeMin} min`);

  // ── 11. Lot Mode A (rapide, non nominatif) + compteur ────
  const r11 = await api("/api/app/invitations", residentCookie, { batch: true, mode: "A", batchCount: 3, prefix: "Invité", date: demain(0), timeStart: "00:00", timeEnd: "22:00", vehicles: 2 });
  const lotA = r11.json as { batchId?: string; invitations?: { qrCode: string; guestName: string; note: string | null }[] };
  check("Mode A → 3 QR « Invité 1/2/3 » + note honnête « non nominatif »", r11.status === 201 && lotA.invitations?.length === 3 && lotA.invitations[0]?.guestName === "Invité 1" && /non nominatif/.test(lotA.invitations[0]?.note ?? ""));
  const g11 = await api(`/api/app/invitations/batch?batchId=${lotA.batchId}`, residentCookie, undefined, "GET");
  const batch11 = g11.json?.batch as { total?: number; arrived?: number } | undefined;
  check("Compteur du lot : 0/3 avant les arrivées", batch11?.total === 3 && batch11?.arrived === 0);
  const s11 = await api("/api/guard/scan", guardCookie, { code: `SMART1|I:${lotA.invitations?.[0]?.qrCode}`, direction: "ENTRY" });
  check("1er invité du lot entre → AUTHORIZED", (s11.json?.result as { status?: string })?.status === "AUTHORIZED");
  const g11b = await api(`/api/app/invitations/batch?batchId=${lotA.batchId}`, residentCookie, undefined, "GET");
  const batch11b = g11b.json?.batch as { arrived?: number; arrivals?: { guestName: string; entryAt: string }[] } | undefined;
  check("Compteur en direct : 1/3 + liste des arrivés avec heure", batch11b?.arrived === 1 && batch11b?.arrivals?.[0]?.guestName === "Invité 1" && Boolean(batch11b?.arrivals?.[0]?.entryAt));

  // ── 12. Lot Mode B (nominatif + WhatsApp individuels) ────
  const r12 = await api("/api/app/invitations", residentCookie, {
    batch: true, mode: "B", date: demain(0), timeStart: "00:00", timeEnd: "23:59",
    guests: [{ name: "Fatou Ndiaye", phone: "76 555 22 11" }, { name: "Omar Sy", phone: "78 000 00 00" }],
  });
  const lotB = r12.json as { batchId?: string; invitations?: { guestName: string; phone: string | null }[]; whatsappResults?: { guestName: string; status: string; message: string }[] };
  check(
    "Mode B → QR nominatifs + WhatsApp individuel par invité",
    r12.status === 201 && lotB.invitations?.length === 2 && lotB.invitations[0]?.guestName === "Fatou Ndiaye" && lotB.invitations[0]?.phone === "+221765552211" && lotB.whatsappResults?.length === 2 && lotB.whatsappResults.every((w) => w.message.includes(`Bonjour ${w.guestName}`)),
  );

  // ── 13. Seuil syndic : 21 invités > seuil 20 → alerte ────
  const r13 = await api("/api/app/invitations", residentCookie, { batch: true, mode: "A", batchCount: 21, prefix: "Fête", date: demain(3), timeStart: "14:00", timeEnd: "20:00", vehicles: 5 });
  const lot13 = r13.json as { syndicAlerte?: boolean; batchId?: string };
  const notifSyndic = await prisma.notification.findFirst({
    where: { userId: syndic.id, title: { contains: "gros effectif" } },
  });
  check("Seuil dépassé (21 > 20) → syndicAlerte + notification syndic (résident, villa, date, heures, véhicules)", r13.status === 201 && lot13.syndicAlerte === true && Boolean(notifSyndic), notifSyndic ? notifSyndic.body.slice(0, 100) : "pas de notif");
  const notifSyndicCount = await prisma.notification.count({ where: { userId: syndic.id } });

  // ── 14. Sous le seuil → pas d'alerte (lot 3 déjà créé) ───
  check("Lot de 3 (< seuil) → pas d'alerte syndic", notifSyndicCount === 1);

  // ── 15. Actions de lot : prolonger + révoquer tout ────────
  const gBefore = await api(`/api/app/invitations/batch?batchId=${lotA.batchId}`, residentCookie, undefined, "GET");
  const endBefore = (gBefore.json?.batch as { endAt: string }).endAt;
  const p15 = await api("/api/app/invitations/batch", residentCookie, { batchId: lotA.batchId, action: "extend", timeEnd: "23:59" }, "PATCH");
  if (p15.status !== 200) console.log("DEBUG EXTEND:", p15.status, JSON.stringify(p15.json));
  const batch15 = p15.json?.batch as { endAt: string; total?: number } | undefined;
  check("Prolonger l'heure de fin du lot → tous les endAt mis à jour sans recréer les QR", p15.status === 200 && new Date(batch15?.endAt ?? "").getTime() > new Date(endBefore).getTime() && batch15?.total === 3);
  const p15b = await api("/api/app/invitations/batch", residentCookie, { batchId: lotA.batchId, action: "revoke_all" }, "PATCH");
  const batch15b = p15b.json?.batch as { revoked?: number; invitations?: { status: string }[] };
  check("Révoquer tout le lot → les QR actifs passent REVOKED", p15b.status === 200 && batch15b?.invitations?.every((i) => i.status === "REVOKED"));

  // ── 16. Ajouter des invités au lot existant ───────────────
  const p16 = await api("/api/app/invitations/batch", residentCookie, { batchId: lotB.batchId, action: "add", mode: "A", batchCount: 2, prefix: "Invité" }, "PATCH");
  const batch16 = p16.json?.batch as { total?: number } | undefined;
  check("Ajouter des invités au lot existant → total 2 → 4", p16.status === 200 && batch16?.total === 4);

  // ── 17. Prolonger une invitation unitaire de 1h ───────────
  const r17 = await api("/api/app/invitations", residentCookie, { type: "GUEST", guestName: "Prolongeable", date: demain(1), timeStart: "18:00", timeEnd: "21:00" });
  const inv17 = (r17.json?.invitations as { id: string; endAt: string }[] | undefined)?.[0];
  const p17 = await api(`/api/app/invitations/${inv17?.id}`, residentCookie, { action: "extend", hours: 1 }, "PATCH");
  const upd17 = p17.json?.invitation as { endAt: string } | undefined;
  check("Prolonger de 1h → endAt +1h", p17.status === 200 && new Date(upd17?.endAt ?? "").getTime() - new Date(inv17?.endAt ?? "").getTime() === 3600_000);

  // ── 18. DELETE : utilisée refusée, non utilisée autorisée ─
  const d17used = await api(`/api/app/invitations/${inv1?.id}`, residentCookie, undefined, "DELETE");
  check("DELETE d'une invitation utilisée → refusé (historique)", d17used.status === 400);
  const d17unused = await api(`/api/app/invitations/${inv17?.id}`, residentCookie, undefined, "DELETE");
  check("DELETE d'une invitation jamais utilisée → autorisé", d17unused.status === 200);

  // ── 19. « Ma maison en direct » : API maison ne casse pas ─
  const maisonRes = await fetch(`${BASE}/api/app/maison`, { headers: { Cookie: residentCookie } });
  check("API maison (accueil) toujours 200", maisonRes.status === 200, `HTTP ${maisonRes.status}`);

  // ── Bilan ─────────────────────────────────────────────────
  const fails = results.filter((r) => !r.ok);
  console.log(`\n=== BILAN : ${results.length - fails.length}/${results.length} PASS ===`);
  if (fails.length > 0) process.exitCode = 1;

  // ── Nettoyage ─────────────────────────────────────────────
  await nettoyerResidence(residence.id);
  console.log("Nettoyage terminé.");
}

async function nettoyerResidence(residenceId: string) {
  const logements = await prisma.logement.findMany({ where: { residenceId }, select: { id: true } });
  const logementIds = logements.map((l) => l.id);
  const users = await prisma.user.findMany({ where: { residenceId }, select: { id: true } });
  const userIds = users.map((u) => u.id);
  const members = await prisma.logementMember.findMany({ where: { logementId: { in: logementIds } }, select: { userId: true } });
  const userIdsAll = [...new Set([...userIds, ...members.map((m) => m.userId)])];
  await prisma.scan.deleteMany({ where: { logementId: { in: logementIds } } });
  await prisma.scan.deleteMany({ where: { invitation: { logement: { residenceId } } } });
  await prisma.invitation.deleteMany({ where: { logementId: { in: logementIds } } });
  await prisma.notification.deleteMany({ where: { userId: { in: userIdsAll } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIdsAll } } });
  await prisma.logementMember.deleteMany({ where: { logementId: { in: logementIds } } });
  await prisma.logement.deleteMany({ where: { residenceId } });
  await prisma.user.deleteMany({ where: { id: { in: userIdsAll } } });
  await prisma.residence.delete({ where: { id: residenceId } });
}

main()
  .catch((e) => {
    console.error("ERREUR :", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
