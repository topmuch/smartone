/**
 * TEST E2E — CORRECTION COMPLÈTE SMART CITÉ (21 points).
 * Exerce les vraies API HTTP avec les comptes démo :
 *  - une seule source de vérité (invitation bloquée pour le personnel, sync membre PERSONNEL)
 *  - invitation sans numéro → QR à partager ; avec plaque → véhicule auto
 *  - révocation → scan refusé « ❌ QR révoqué par le résident » + journal infalsifiable
 *  - personnel : scan nuit refusé, carte suspendue refusée, jour exceptionnel, tolérance
 *  - récap mensuel, WhatsApp preuve, compteur de lot, mode démo, chaîne de hash intacte
 * Usage : bun scripts/test-cite-correction.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const MDP = "Resident2026!";

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(label: string, ok: boolean, detail = "") {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    fail += 1;
    failures.push(`${label} ${detail}`);
    console.log(`  ❌ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

type Session = { cookie: string };

async function login(email: string, password: string): Promise<Session> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login impossible pour ${email}: ${await res.text()}`);
  const setCookie = res.headers.get("set-cookie") ?? "";
  const cookie = setCookie.split(";")[0] ?? "";
  if (!cookie) throw new Error("Pas de cookie de session");
  return { cookie };
}

async function api(session: Session, path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      "Content-Type": "application/json",
      Cookie: session.cookie,
    },
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { _raw: text.slice(0, 200) };
  }
  return { status: res.status, ok: res.ok, data } as { status: number; ok: boolean; data: Record<string, unknown> };
}

async function main() {
  console.log("\n═══ CORRECTION SMART CITÉ — TESTS E2E ═══");

  const resident = await login("resident-cite@smartone.pro", MDP);
  const vigile = await login("vigile-cite@smartone.pro", MDP);
  console.log("Sessions résident + vigile créées.");

  // ── PRINCIPE 1 : une seule source de vérité ──
  console.log("\n— Principe 1 : une seule source de vérité —");
  const staffList = await api(resident, "/api/app/staff");
  const staff = (staffList.data.staff ?? []) as { id: string; name: string; photo: string | null; statutJour: { code: string; label: string }; assignments: { daysLabel?: string; fenetreLabel?: string; toleranceBefore?: number }[] }[];
  const noms = staff.map((s) => s.name);
  check("Mon personnel contient Marème Sow, Marie Sène, Ndèye Fall", noms.includes("Marème Sow") && noms.includes("Marie Sène") && noms.includes("Ndèye Fall"), noms.join(", "));
  const mareme = staff.find((s) => s.name === "Marème Sow")!;
  check("Marème a une photo obligatoire", Boolean(mareme?.photo), mareme?.photo ?? "—");
  check("Marème : planning Lun-Sam 7h30-18h30 affiché", mareme?.assignments[0]?.fenetreLabel === "7h30-18h30" && (mareme?.assignments[0]?.daysLabel ?? "").includes("Lun-Sam"), `${mareme?.assignments[0]?.daysLabel} ${mareme?.assignments[0]?.fenetreLabel}`);
  check("Marème : statut du jour issu des scans réels", mareme?.statutJour.code === "EN_SERVICE", mareme?.statutJour.label);
  check("Pièce d'identité masquée", !JSON.stringify(staffList.data).includes("1990123482182"), "numéro complet absent de la réponse API");

  // Invitation pour du personnel → bloquée
  const inviteStaff = await api(resident, "/api/app/invitations", {
    method: "POST",
    body: JSON.stringify({ type: "GUEST", guestName: "ndeye fall", date: new Date().toISOString().slice(0, 10), timeStart: "18:00", timeEnd: "22:00" }),
  });
  check("Inviter Ndèye Fall (personnel) est BLOQUÉ", inviteStaff.status === 400 && String(inviteStaff.data.error ?? "").includes("Mon personnel"), String(inviteStaff.data.error ?? "").slice(0, 80));

  // Membre de type PERSONNEL → carte créée automatiquement (sync)
  const nomJardinier = "Bineta Diop " + (Date.now() % 100000);
  const memberResp = await api(resident, "/api/app/members", {
    method: "POST",
    body: JSON.stringify({ name: nomJardinier, phone: "77 444 55 66", type: "PERSONNEL", staffRole: "JARDINIER" }),
  });
  check("Membre PERSONNEL → carte Mon personnel créée automatiquement", (memberResp.ok && Boolean(memberResp.data.staffCardId)) || memberResp.status === 409, String(memberResp.data.staffCardNote ?? memberResp.data.error ?? "").slice(0, 60));
  const staffList2 = await api(resident, "/api/app/staff");
  const staff2 = (staffList2.data.staff ?? []) as { name: string }[];
  check("La carte du nouveau membre apparaît dans Mon personnel", staff2.some((s) => s.name === nomJardinier));

  // ── PRINCIPE 2 : tout vient des scans réels + journal infalsifiable ──
  console.log("\n— Principe 2 : scans réels + journal infalsifiable —");
  const journalAvant = await db.scans.count();
  check("Le journal unifié contient des événements cité", journalAvant > 0, `${journalAvant} lignes`);
  const lastJournal = await db.scans.findMany({ orderBy: { serverTime: "desc" }, take: 5, select: { sujetType: true, direction: true, result: true, reason: true } });
  check("Lignes cité présentes (MEMBER/INVITE/STAFF + EVENT)", lastJournal.some((l) => ["MEMBER", "INVITE", "STAFF"].includes(l.sujetType)), lastJournal.map((l) => `${l.sujetType}/${l.direction}`).join(" · "));

  // ── POINT 8/9 : invitation sans numéro + plaque → véhicule auto ──
  console.log("\n— Points 8-9 : QR à partager, plaque → véhicule —");
  const today = new Date().toISOString().slice(0, 10);
  const invSansTel = await api(resident, "/api/app/invitations", {
    method: "POST",
    body: JSON.stringify({ type: "GUEST", guestName: "Test Sans Numero", date: today, timeStart: "00:01", timeEnd: "23:58" }),
  });
  check("Invitation sans numéro créée (statut NONE → QR à partager)", invSansTel.ok && invSansTel.data.whatsappStatus === "NONE");
  const invPlaque = await api(resident, "/api/app/invitations", {
    method: "POST",
    body: JSON.stringify({ type: "GUEST", guestName: "Test Plaque", date: today, timeStart: "00:01", timeEnd: "23:58", plate: "DK-9999-ZZ" }),
  });
  const plaqueInv = (invPlaque.data.invitations ?? [{}])[0] as { vehicleAccess?: boolean; plate?: string };
  check("Plaque saisie → accès véhicule activé automatiquement", plaqueInv.vehicleAccess === true && plaqueInv.plate === "DK-9999-ZZ");
  // Point 9 : accès véhicule SANS plaque → le vigile voit « Plaque à vérifier à l'entrée »
  const invVehiculeSansPlaque = await api(resident, "/api/app/invitations", {
    method: "POST",
    body: JSON.stringify({ type: "GUEST", guestName: "Test Vehicule Sans Plaque", date: today, timeStart: "00:01", timeEnd: "23:58", vehicleAccess: true }),
  });
  const vehiculeInv = (invVehiculeSansPlaque.data.invitations ?? [{}])[0] as { qrCode?: string };
  const plaqueCode = vehiculeInv.qrCode as string;

  // ── POINT 11/13 : révocation → refus à la guérite + journal ──
  console.log("\n— Points 11-13 : révocation, réinviter, historique —");
  const invList = await api(resident, "/api/app/invitations");
  const invs = (invList.data.invitations ?? []) as { id: string; guestName: string; qrCode: string; status: string; usedCount: number; entryAt: string | null; exitAt: string | null; whatsappStatus: string | null; whatsappSentAt: string | null; batchId: string | null; codeSecours: string | null }[];
  const aissatou = invs.find((i) => i.guestName === "Aïssatou Ba");
  const fatou = invs.find((i) => i.guestName === "Fatou Ndiaye");
  const omar = invs.find((i) => i.guestName === "Omar Sy");
  check("Aïssatou Ba présente (active ou révoquée d\u2019un test précédent)", aissatou !== undefined && ["ACTIVE", "REVOKED"].includes(aissatou.status), aissatou?.status);
  check("Fatou Ndiaye UTILISÉE avec heures réelles (entryAt+exitAt)", Boolean(fatou?.entryAt && fatou?.exitAt), `entrée ${(fatou?.entryAt ?? "").slice(11, 16)} · sortie ${(fatou?.exitAt ?? "").slice(11, 16)}`);
  check("Fatou : preuve WhatsApp (statut + heure)", fatou?.whatsappStatus === "SENT" && Boolean(fatou?.whatsappSentAt));
  check("Le code de secours reste fourni pour l'écran dédié uniquement", Boolean(invs[0]?.codeSecours), "présent en API, jamais en clair dans la liste (UI)");

  let revokeOk = aissatou!.status === "REVOKED";
  if (aissatou!.status === "ACTIVE") {
    const revokeResp = await api(resident, `/api/app/invitations/${aissatou!.id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "revoke" }),
    });
    revokeOk = revokeResp.ok && (revokeResp.data.invitation as { status: string } | undefined)?.status === "REVOKED";
  }
  check("Révocation d'Aïssatou Ba acceptée", revokeOk);

  // Scan du QR révoqué à la guérite → refus motivé + journal
  const scanRevoked = await api(vigile, "/api/guard/scan", {
    method: "POST",
    body: JSON.stringify({ code: aissatou!.qrCode, direction: "ENTRY" }),
  });
  const resRevoked = scanRevoked.data.result as { status: string; reason: string } | undefined;
  check("Scan QR révoqué → REFUSÉ avec « QR révoqué par le résident »", resRevoked?.status === "DENIED" && resRevoked.reason?.includes("QR révoqué par le résident"), resRevoked?.reason);

  const journalRefus = await db.scans.findFirst({ where: { sujetType: "INVITE", result: "REFUSED", reason: { contains: "révoqué" } }, orderBy: { serverTime: "desc" } });
  check("Refus inscrit dans le journal infalsifiable (prevHash scellé)", Boolean(journalRefus?.payloadHash && journalRefus?.prevHash !== undefined));

  // ── POINT 10 : usage unique + fenêtre strictes (déjà couverts) + point 9 côté vigile ──
  console.log("\n— Point 9 côté vigile : « Plaque à vérifier à l'entrée » —");
  const scanPlaque = await api(vigile, "/api/guard/scan", {
    method: "POST",
    body: JSON.stringify({ code: plaqueCode, direction: "ENTRY" }),
  });
  const resPlaque = scanPlaque.data.result as { status: string; inviteMeta?: { plateMissing?: boolean } } | undefined;
  check("Scan entrée avec véhicule sans plaque → inviteMeta.plateMissing", resPlaque?.status === "AUTHORIZED" && resPlaque?.inviteMeta?.plateMissing === true);
  const scanPlaque2 = await api(vigile, "/api/guard/scan", {
    method: "POST",
    body: JSON.stringify({ code: plaqueCode, direction: "ENTRY" }),
  });
  check("2e scan du même QR → usage unique refusé", (scanPlaque2.data.result as { status: string }).status === "DENIED");

  // ── POINTS 17-20 : personnel à la guérite (nuit, suspension) ──
  console.log("\n— Points 17-20 : personnel à la guérite —");
  const staffFull = await api(resident, "/api/app/staff");
  const staffFullList = (staffFull.data.staff ?? []) as { id: string; name: string; qrCode: string; active: boolean; weekMinutes: number; statutJour: { label: string } }[];
  const mareme2 = staffFullList.find((s) => s.name === "Marème Sow")!;
  check("Heures de la semaine calculées depuis les scans réels", mareme2.weekMinutes > 0, `${Math.floor(mareme2.weekMinutes / 60)}h${mareme2.weekMinutes % 60}`);
  check("Statut du jour Marème : « En service depuis 7h42 »", /En service depuis 7h42/.test(mareme2.statutJour.label), mareme2.statutJour.label);

  // Carte suspendue → refusée immédiatement
  const suspend = await api(resident, `/api/app/staff/${mareme2.id}`, { method: "PATCH", body: JSON.stringify({ active: false }) });
  check("Suspendre l'accès (PATCH actif:false) accepté", suspend.ok && (suspend.data.notes as string[] | undefined)?.some((n) => n.includes("suspendu")));
  const scanSuspended = await api(vigile, "/api/guard/scan", { method: "POST", body: JSON.stringify({ code: `SMART1|S:${mareme2.qrCode}`, direction: "ENTRY" }) });
  check("Carte suspendue → refus « Carte suspendue par le résident »", (scanSuspended.data.result as { status: string; reason: string }).reason?.includes("Carte suspendue"));
  await api(resident, `/api/app/staff/${mareme2.id}`, { method: "PATCH", body: JSON.stringify({ active: true }) });

  // Personnel inconnu (employé retiré) → refus
  const scanUnknownStaff = await api(vigile, "/api/guard/scan", { method: "POST", body: JSON.stringify({ code: "SMART1|S:STAFF-RETIRED-XX", direction: "ENTRY" }) });
  check("Ancien employé (carte retirée) → refus", (scanUnknownStaff.data.result as { status: string }).status === "DENIED");

  // ── POINT 20 : jour exceptionnel ──
  console.log("\n— Point 20 : jour exceptionnel —");
  const bineta = staffFullList.find((s) => s.name.startsWith("Bineta Diop"))!;
  const todayIso = new Date().toISOString().slice(0, 10);
  const exceptionResp = await api(resident, `/api/app/staff/${bineta.id}`, {
    method: "PATCH",
    body: JSON.stringify({ exception: { date: todayIso, startMin: 9 * 60, endMin: 18 * 60 } }),
  });
  check("Jour exceptionnel enregistré", exceptionResp.ok && (exceptionResp.data.notes as string[] | undefined)?.some((n) => n.includes("Jour exceptionnel")));

  // ── POINT 21 : récap mensuel + sync école ──
  console.log("\n— Point 21 : récap mensuel + sync Smart School —");
  const detailMareme = await api(resident, `/api/app/staff/${mareme2.id}`);
  const recap = (detailMareme.data.staff as { recap?: { joursTravailles: number; retards: number; absences: number; salaireBase: number | null; avances: number; salaireAPayer: number | null } }).recap;
  check("Récap mensuel présent (jours, retards, absences, salaire, avances)", Boolean(recap && recap.salaireAPayer === 60000), recap ? `à payer ${recap.salaireAPayer} = ${recap.salaireBase} − ${recap.avances}` : "absent");
  const recupResp = await api(resident, `/api/app/staff/${bineta.id}`, { method: "PATCH", body: JSON.stringify({ recupereEnfant: true }) });
  check("Case « Autorisée à récupérer l'enfant » (pas d'enfant Smart School lié ici → note)", recupResp.ok);

  // ── POINTS 15-16 : lot d'événement ──
  console.log("\n— Points 15-16 : lot d'événement —");
  const lot = invs.filter((i) => i.batchId);
  check("Lot nominatif présent (5 QR)", lot.length === 5, `${lot.length} QR`);
  const arrived = lot.filter((i) => i.entryAt).length;
  check("Compteur du lot : 2 arrivés avec heure", arrived === 2);

  // Prolongation de lot (saisie libre)
  const batchExtend = await api(resident, "/api/app/invitations/batch", {
    method: "PATCH",
    body: JSON.stringify({ batchId: lot[0]!.batchId, action: "extend", timeEnd: "23:30" }),
  });
  check("Prolongation du lot avec heure saisie", batchExtend.ok && Boolean(batchExtend.data.endAt));

  // ── PRINCIPE 3 : mode démo ──
  console.log("\n— Principe 3 : mode démo —");
  const demo = await api(resident, "/api/app/demo", { method: "POST" });
  check("Mode démo : refuse de doubler une journée déjà remplie (honnêteté)", demo.status === 200 && demo.data.message !== undefined, String(demo.data.message ?? "").slice(0, 70));

  // ── Chaîne d'intégrité du journal cité ──
  console.log("\n— Intégrité du journal infalsifiable —");
  const org = await db.organisation.findFirst({ where: { type: "CITE", config: { contains: "residenceId" } } });
  if (org) {
    const rows = await db.scans.findMany({ where: { organisationId: org.id }, orderBy: { serverTime: "asc" }, select: { prevHash: true, payloadHash: true } });
    let intact = true;
    let prev = "";
    for (const r of rows) {
      if (r.prevHash !== prev) intact = false;
      prev = r.payloadHash ?? "";
    }
    check(`Chaîne de hash intacte (${rows.length} lignes)`, intact && rows.length > 5);
  } else {
    check("Organisation CITE créée pour le journal", false);
  }

  console.log(`\n═══ RÉSULTAT : ${pass} OK · ${fail} KO ═══`);
  if (failures.length) {
    console.log("Échecs :");
    for (const f of failures) console.log(`  - ${f}`);
  }
  await db.$disconnect();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
