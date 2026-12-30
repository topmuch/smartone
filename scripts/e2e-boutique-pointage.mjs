// ─────────────────────────────────────────────────────────────
// E2E — « Pointage intelligent pour petites boutiques » (Smart Business)
// Parcours complet du cahier des charges :
//   1. Le patron crée SA boutique en auto-inscription (sans superadmin)
//   2. Il ajoute ses employés (identifiants générés)
//   3. GPS de la boutique (PATCH) + QR mural (affiche PDF)
//   4. L'employé scanne le QR (boutique-resolve) → selfie → GPS → pointage
//      - refus sans selfie, refus HORS_ZONE, entrée acceptée, sortie acceptée
//   5. Journal patron : rows, hasSelfie, GPS, selfie à la demande
//   6. Exports Excel (CSV) et PDF + affiche QR PDF
//   7. Chaîne d'intégrité du journal intacte
// Usage : node scripts/e2e-boutique-pointage.mjs [baseUrl]
// ─────────────────────────────────────────────────────────────
const BASE = process.argv[2] || "http://localhost:3000";
// TAG strictement numérique : un TAG base36 (« akxcjt ») peut ne contenir AUCUN
// chiffre et rendrait le téléphone généré invalide (< 8 chiffres) → 400 en cascade.
const TAG = String(Date.now()).slice(-6);
let passed = 0;
let failed = 0;

function check(label, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`  ✅ ${label}${extra ? ` — ${extra}` : ""}`);
  } else {
    failed++;
    console.log(`  ❌ ${label}${extra ? ` — ${extra}` : ""}`);
  }
}

/** Jar de cookies minimal (un jar par session). */
function jar() {
  const store = new Map();
  return {
    capture(res) {
      const raw = res.headers.getSetCookie?.() ?? [];
      for (const c of raw) {
        const [pair] = c.split(";");
        const idx = pair.indexOf("=");
        if (idx > 0) store.set(pair.slice(0, idx), pair.slice(idx + 1));
      }
    },
    header() {
      return [...store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

async function api(path, { method = "GET", body, jar: j } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(j && j.header() ? { Cookie: j.header() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if (j) j.capture(res);
  return res;
}

const SELFIE =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AmgA//9k=";

console.log(`\nE2E boutiques — base ${BASE}\n`);

// ── 1. Inscription publique du patron ─────────────────────────
console.log("1. Auto-inscription du patron");
const patronJar = jar();
const pwdWeak = await api("/api/business/register", {
  method: "POST",
  body: { boutiqueName: `Boutique Test ${TAG}`, name: `Patron ${TAG}`, phone: `+2217710${TAG.padStart(6, "0").slice(0, 6)}`, email: `patron.${TAG}@test.pro`, password: "abc1" },
});
check("mot de passe faible refusé (400)", pwdWeak.status === 400);

const reg = await api("/api/business/register", {
  method: "POST",
  body: {
    boutiqueName: `Boutique Test ${TAG}`,
    name: `Patron ${TAG}`,
    phone: `+2217710${TAG.padStart(6, "0").slice(0, 6)}`,
    email: `patron.${TAG}@test.pro`,
    password: `Patron${TAG}!`,
  },
});
patronJar.capture(reg);
const regJson = await reg.json().catch(() => null);
check("inscription 201 + session", reg.status === 201 && regJson?.boutique?.id, `boutique ${regJson?.boutique?.code}`);
const orgId = regJson?.organisation?.id;
const boutiqueId = regJson?.boutique?.id;
const boutiqueCode = regJson?.boutique?.code;

const regDup = await api("/api/business/register", {
  method: "POST",
  body: { boutiqueName: `X ${TAG}`, name: `X ${TAG}`, phone: `+2217720${TAG.padStart(6, "0").slice(0, 6)}`, email: `patron.${TAG}@test.pro`, password: `Patron${TAG}!` },
});
check("email déjà utilisé refusé (409)", regDup.status === 409);

// ── 1.5. VALIDATION SUPERADMIN : l'auto-inscription naît en PENDING ──
const dashPending = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: patronJar });
check("espace patron bloqué tant que non validé (403 PENDING)", dashPending.status === 403);
const adminJar = jar();
const adminLogin = await api("/api/auth/login", {
  method: "POST",
  body: { email: process.env.SUPERADMIN_EMAIL || "admin@smartone.pro", password: process.env.SUPERADMIN_PWD || "Admin2026!" },
});
adminJar.capture(adminLogin);
check("connexion superadmin OK", adminLogin.status === 200);
const validation = await api("/api/core/organisations", { method: "PATCH", jar: adminJar, body: { id: orgId, status: "ACTIVE" } });
check("superadmin valide la boutique (PENDING → ACTIVE)", validation.status === 200);

// ── 2. Espace patron : dashboard, GPS boutique, employé ────────
console.log("2. Espace patron");
const dash = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: patronJar });
const dashJson = await dash.json().catch(() => null);
check("dashboard 200 (PATRON)", dash.status === 200 && dashJson?.compteurs);
check("chaîne d'intégrité intacte après inscription", dashJson?.integrity?.intact === true);

const gps = await api(`/api/business/boutiques?orgId=${orgId}`, {
  method: "PATCH",
  jar: patronJar,
  body: { id: boutiqueId, lat: 14.7419, lng: -17.4667, rayonM: 150 },
});
check("GPS boutique enregistré (PATCH)", gps.status === 200);

// Boutique sans orgId → 401
const noAuth = await api("/api/business/boutiques?orgId=zz");
check("API sans session → 401", noAuth.status === 401);

// ── 3. Employé : création + identifiants + connexion ───────────
console.log("3. Employé");
const empRes = await api(`/api/business/employes?orgId=${orgId}`, {
  method: "POST",
  jar: patronJar,
  body: {
    name: `Employe ${TAG}`,
    phone: `+2217755${TAG.padStart(6, "0").slice(0, 6)}`,
    poste: "Vendeur",
    salaryType: "JOURNALIER",
    salaireBase: 7000,
    affectations: [{ uniteId: boutiqueId, days: [1, 2, 3, 4, 5, 6, 7], startHour: 8, endHour: 20 }],
  },
});
const empJson = await empRes.json().catch(() => null);
check("employé créé + identifiants générés", empRes.status === 201 && empJson?.credentials?.login && empJson?.credentials?.password, empJson?.credentials?.login);

const empJar = jar();
const empLogin = await api("/api/auth/login", {
  method: "POST",
  body: { email: empJson.credentials.login, password: empJson.credentials.password },
});
empJar.capture(empLogin);
check("connexion employé OK", empLogin.status === 200);

const qr = await api(`/api/business/employe/qr?orgId=${orgId}`, { jar: empJar });
const qrJson = await qr.json().catch(() => null);
check("PWA employé : QR rotatif + affectation", qr.status === 200 && qrJson?.affectations?.some((a) => a.uniteId === boutiqueId));

// ── 4. Scan du QR mural (boutique-resolve) ─────────────────────
console.log("4. Scan du QR mural par l'employé");
const resolve = await api(`/api/business/boutique-resolve?u=${boutiqueId}`, { jar: empJar });
const resolveJson = await resolve.json().catch(() => null);
check("QR mural résolu : boutique + org + affecté + GPS", resolve.status === 200 && resolveJson?.orgId === orgId && resolveJson?.affected === true && resolveJson?.hasGps === true, resolveJson?.uniteName);
const resolveBad = await api("/api/business/boutique-resolve?code=BQE-ZZZZ", { jar: empJar });
check("QR inconnu → 404", resolveBad.status === 404);
const resolveWrongRole = await api(`/api/business/boutique-resolve?u=${boutiqueId}`, { jar: patronJar });
check("patron ne peut pas pointer via son compte (403)", resolveWrongRole.status === 403);

// ── 5. Pointage : refus anti-triche puis entrée + sortie ────────
console.log("5. Pointage (selfie + GPS)");
const pNoSelfie = await api(`/api/business/pointage?orgId=${orgId}`, {
  method: "POST",
  jar: empJar,
  body: { uniteId: boutiqueId, gpsLat: 14.7419, gpsLng: -17.4667 },
});
const pNoSelfieJson = await pNoSelfie.json().catch(() => null);
check("sans selfie → REFUSED SELFIE_REQUIS (200)", pNoSelfie.status === 200 && pNoSelfieJson?.status === "REFUSED" && pNoSelfieJson?.reasonCode === "SELFIE_REQUIS");

const pFar = await api(`/api/business/pointage?orgId=${orgId}`, {
  method: "POST",
  jar: empJar,
  body: { uniteId: boutiqueId, selfie: SELFIE, gpsLat: 14.75, gpsLng: -17.46 },
});
const pFarJson = await pFar.json().catch(() => null);
check("GPS à ~1 km → REFUSED HORS_ZONE", pFar.status === 200 && pFarJson?.status === "REFUSED" && pFarJson?.reasonCode === "HORS_ZONE");

const pOk = await api(`/api/business/pointage?orgId=${orgId}`, {
  method: "POST",
  jar: empJar,
  body: { uniteId: boutiqueId, selfie: SELFIE, gpsLat: 14.7419, gpsLng: -17.4667 },
});
const pOkJson = await pOk.json().catch(() => null);
check("entrée acceptée : selfie + GPS dans le rayon", pOk.status === 200 && pOkJson?.status === "ACCEPTED" && pOkJson?.direction === "ENTRY", `à ${pOkJson?.heure}, retard ${pOkJson?.retardMinutes ?? "aucun"}`);
// Règles de retard (spécification) : ≤ 15 min de tolérance → aucun retard ;
// 16–120 min → « Retard de XhXX » ; > 120 min → « Arrivée hors horaire » (retardMinutes = null, horsHoraire = true).
const jourEntree = pOkJson?.heureIso?.slice(0, 10) ?? "";
const ecartMin = jourEntree
  ? Math.round((new Date(pOkJson.heureIso).getTime() - new Date(`${jourEntree}T08:00:00.000Z`).getTime()) / 60_000)
  : null;
const retardAttendu = ecartMin != null && ecartMin > 15 && ecartMin <= 120 ? ecartMin : null;
const horsHoraireAttendu = ecartMin != null && ecartMin > 120;
check(
  "retard conforme aux règles (tolérance 15 min / hors horaire > 120 min)",
  ecartMin != null && pOkJson?.retardMinutes === retardAttendu && pOkJson?.horsHoraire === horsHoraireAttendu,
  `écart ${ecartMin} min → ${horsHoraireAttendu ? "hors horaire" : retardAttendu != null ? `retard ${retardAttendu} min` : "à l'heure (tolérance)"}`
);

const pOut = await api(`/api/business/pointage?orgId=${orgId}`, {
  method: "POST",
  jar: empJar,
  body: { uniteId: boutiqueId, selfie: SELFIE, gpsLat: 14.7419, gpsLng: -17.4667 },
});
const pOutJson = await pOut.json().catch(() => null);
check("re-pointage → sortie automatique", pOut.status === 200 && pOutJson?.status === "ACCEPTED" && pOutJson?.direction === "EXIT");

// ── 6. Journal patron : preuves (selfie, GPS) + exports ────────
console.log("6. Journal + exports");
const jour = await api(`/api/business/journal?orgId=${orgId}&limit=50`, { jar: patronJar });
const jourJson = await jour.json().catch(() => null);
const rows = jourJson?.scans ?? [];
check("journal 200 : refus et acceptés", jour.status === 200 && rows.length >= 4, `${rows.length} lignes`);
const acceptedEntry = rows.find((r) => r.result === "ACCEPTED" && r.direction === "ENTRY");
check("ligne acceptée : selfie + GPS enregistrés", acceptedEntry?.hasSelfie === true && acceptedEntry?.gpsLat != null && acceptedEntry?.gpsLng != null);
const refusedRow = rows.find((r) => r.result === "REFUSED" && r.reason === "HORS_ZONE");
check("refus HORS_ZONE journalisé avec GPS du fraudeur", Boolean(refusedRow) && refusedRow?.gpsLat != null);

const self = await api(`/api/business/journal/selfie?orgId=${orgId}&scanId=${acceptedEntry?.id}`, { jar: patronJar });
const selfJson = await self.json().catch(() => null);
check("selfie du pointage consultable (dataURL)", self.status === 200 && selfJson?.selfieUrl?.startsWith("data:image/"));

const selfEmp = await api(`/api/business/journal/selfie?orgId=${orgId}&scanId=${acceptedEntry?.id}`, { jar: empJar });
check("employé ne peut pas lire le journal/selfie (403)", selfEmp.status === 403);

const today = new Date().toISOString().slice(0, 10);
const exportCsv = await api(`/api/business/export?orgId=${orgId}&du=${today}&au=${today}&format=csv`, { jar: patronJar });
const csvBuf = Buffer.from(await exportCsv.arrayBuffer());
const bomOk = csvBuf.subarray(0, 3).toString("hex") === "efbbbf"; // BOM UTF-8 (res.text() le retire, on lit les octets)
const csvText = csvBuf.toString("utf8");
// Une ligne = une JOURNÉE d'un employé (entrée + sortie regroupées) + une ligne par refus :
// ici 4 scans → 1 session + 2 refus + entête = 4 lignes.
check("export CSV (Excel) : BOM UTF-8 + entête + lignes", exportCsv.status === 200 && exportCsv.headers.get("content-type").includes("csv") && bomOk && csvText.includes("Employé") && csvText.split("\r\n").length >= 4, `${csvBuf.length} octets`);
check("CSV contient l'employé et les refus", csvText.includes(`EMPLOYE ${TAG}`) && csvText.includes("Refusé (HORS_ZONE)"));

const exportPdf = await api(`/api/business/export?orgId=${orgId}&du=${today}&au=${today}&format=pdf`, { jar: patronJar });
const pdfBytes = Buffer.from(await exportPdf.arrayBuffer());
check("export PDF : %PDF + Content-Disposition", exportPdf.status === 200 && exportPdf.headers.get("content-type").includes("pdf") && pdfBytes.subarray(0, 5).toString() === "%PDF-", `${Math.round(pdfBytes.length / 1024)} Ko`);
const pdfTxt = pdfBytes.toString("latin1");
check("PDF contient récap + chaîne d'intégrité", pdfTxt.includes("Rapport de pointage") && pdfTxt.includes("integrit") || pdfTxt.includes("Chaîne"));

const poster = await api(`/api/business/boutiques/qr-pdf?orgId=${orgId}&id=${boutiqueId}`, { jar: patronJar });
const posterBytes = Buffer.from(await poster.arrayBuffer());
check("affiche QR mural PDF générée", poster.status === 200 && posterBytes.subarray(0, 5).toString() === "%PDF-", `${Math.round(posterBytes.length / 1024)} Ko`);

const posterEmp = await api(`/api/business/boutiques/qr-pdf?orgId=${orgId}&id=${boutiqueId}`, { jar: empJar });
check("affiche QR réservée au patron (403)", posterEmp.status === 403);

// ── 7. Pages ───────────────────────────────────────────────────
console.log("7. Pages");
const insPage = await fetch(`${BASE}/business/inscription`);
check("/business/inscription publique (200)", insPage.status === 200);
const pointerNoAuth = await fetch(`${BASE}/business/pointer?u=${boutiqueId}`, { redirect: "manual" });
check("/business/pointer sans session → redirection login", [302, 307].includes(pointerNoAuth.status) && String(pointerNoAuth.headers.get("location") ?? "").includes("/login"), String(pointerNoAuth.headers.get("location") ?? "").slice(0, 60));
const pointerPage = await fetch(`${BASE}/business/pointer?u=${boutiqueId}`, { headers: { Cookie: empJar.header() }, redirect: "manual" });
check("/business/pointer avec session employé → 200", pointerPage.status === 200);

// ── 8. Chaîne d'intégrité finale ───────────────────────────────
console.log("8. Intégrité");
const dash2 = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: patronJar });
const dash2Json = await dash2.json().catch(() => null);
check("chaîne d'intégrité intacte (scellée par hash SHA-256)", dash2Json?.integrity?.intact === true, `${dash2Json?.integrity?.total} scans`);

// ── Nettoyage ──────────────────────────────────────────────────
console.log("\nNettoyage des données de test…");
try {
  const { DatabaseSync } = await import("node:sqlite");
  const dbPath = process.env.DATABASE_URL?.replace(/^file:/, "") || "/home/z/my-project/db/custom.db";
  const db = new DatabaseSync(dbPath);
  const orgs = db.prepare("SELECT id FROM organisations WHERE name = ?").all(`Boutique Test ${TAG}`);
  for (const { id: oid } of orgs) {
    db.exec(
      `DELETE FROM scans WHERE organisationId='${oid}';
       DELETE FROM statut_boutique_jour WHERE uniteId IN (SELECT id FROM unites WHERE organisationId='${oid}');
       DELETE FROM affectations_employes WHERE employeId IN (SELECT id FROM employes WHERE organisationId='${oid}');
       DELETE FROM lignes_paie WHERE periodeId IN (SELECT id FROM periodes_paie WHERE organisationId='${oid}');
       DELETE FROM periodes_paie WHERE organisationId='${oid}';
       DELETE FROM employes WHERE organisationId='${oid}';
       DELETE FROM membres_organisation WHERE organisationId='${oid}';
       DELETE FROM unites WHERE organisationId='${oid}';
       DELETE FROM organisations WHERE id='${oid}';`
    );
  }
  db.exec(
    `DELETE FROM Session WHERE userId IN (SELECT id FROM User WHERE email LIKE '%${TAG}@test.pro' OR name LIKE '%${TAG}%');
     DELETE FROM Notification WHERE userId IN (SELECT id FROM User WHERE email LIKE '%${TAG}@test.pro' OR name LIKE '%${TAG}%');
     DELETE FROM User WHERE email LIKE '%${TAG}@test.pro' OR name LIKE '%${TAG}%'`
  );
  db.close();
  console.log("  données de test supprimées");
} catch (e) {
  console.log(`  nettoyage partiel (${e.message})`);
}

console.log(`\n════════════════════════════════════`);
console.log(`Résultat : ${passed} réussis, ${failed} échoués`);
process.exit(failed > 0 ? 1 : 0);
