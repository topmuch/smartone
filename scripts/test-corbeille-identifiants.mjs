/**
 * Test end-to-end des 3 fonctionnalités :
 *  F1 — Corbeille superadmin : « Suppression définitive » immédiate et totale
 *       (élèves, classes, tuteurs, SCANS, logs… + comptes orphelins supprimés).
 *  F2 — Première connexion directeur : changement de mot de passe obligatoire
 *       puis arrivée DIRECTE dans SON espace (jamais /organisations).
 *  F3 — Identifiants centralisés @smart-one.pro :
 *       école → ecole…@smart-one.pro, commerce → nom@smart-one.pro,
 *       employé/parent/résident → nom@smart-one.pro.
 * Usage : node scripts/test-corbeille-identifiants.mjs [baseUrl]
 */
const BASE = process.argv[2] || "http://localhost:3000";
const TAG = String(Date.now()).slice(-6);
let passed = 0;
let failed = 0;

function check(label, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`  OK ${label}${extra ? ` — ${extra}` : ""}`);
  } else {
    failed++;
    console.log(`  ECHEC ${label}${extra ? ` — ${extra}` : ""}`);
  }
}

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
    headers: { "Content-Type": "application/json", ...(j?.header() ? { Cookie: j.header() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  if (j) j.capture(res);
  return res;
}

const PHOTO =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAQAAAAAAAAAAAAAAAAAAAAv/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AmgA//9k=";

const dbPath = process.env.DATABASE_URL?.replace(/^file:/, "") || "/home/z/my-project/db/custom.db";
const { DatabaseSync } = await import("node:sqlite");
const sql = new DatabaseSync(dbPath);
const q = (text) => sql.prepare(text).all();
const run = (text, ...params) => sql.prepare(text).run(...params);

console.log(`\nTest corbeille + première connexion + identifiants @smart-one.pro — base ${BASE}\n`);

// ── F3.0 — Générateurs (unitaire, sans écriture) ─────────────────
console.log("F3 — Générateur centralisé @smart-one.pro");
const { generateUniqueIdentifier, isPlatformIdentifier } = await import("../src/core/credentials.ts");
const { emailDirecteur, emailEnseignant, concatSlug } = await import("../src/core/school-accounts.ts");
check("École Dieuppeul → ecoledieuppeul@smart-one.pro", (await emailDirecteur("École Dieuppeul")).endsWith("ecoledieuppeul@smart-one.pro"));
check("Amina Boutique (entité) → aminaboutique@smart-one.pro", concatSlug("Amina Boutique") === "aminaboutique");
check("Astou Diop (employé) → astoudiop@smart-one.pro", (await emailEnseignant("Astou Diop")).endsWith("astoudiop@smart-one.pro"));
check("Fatou Niang (parent) → fatouniang@smart-one.pro", (await generateUniqueIdentifier("Fatou Niang")).endsWith("fatouniang@smart-one.pro"));
check("email personnel ≠ identifiant plateforme", !isPlatformIdentifier("madame@gmail.com") && isPlatformIdentifier("direction.mermoz2@plateforme.sn"));

// ── Connexion superadmin ─────────────────────────────────────────
const adminJar = jar();
const adminLogin = await api("/api/auth/login", {
  method: "POST",
  jar: adminJar,
  body: { email: process.env.SUPERADMIN_EMAIL || "admin@smartone.pro", password: process.env.SUPERADMIN_PWD || "Admin2026!", portal: "admin" },
});
check("connexion superadmin", adminLogin.status === 200);

// ── F3.1 — Création d'une école : identifiant du directeur ───────
const nomEcole = `Ecole Test ${TAG}`;
const dirPhone = `+2217760${TAG}00`.replace(/(\d{13})\d+/, "$1").slice(0, 13);
const createRes = await api("/api/superadmin/ecoles", {
  method: "POST",
  jar: adminJar,
  body: { name: nomEcole, ville: "Dakar", directeurName: `Directeur ${TAG}`, directeurPhone: dirPhone },
});
const createJson = await createRes.json().catch(() => null);
check("école créée (201)", createRes.status === 201, createJson?.error);
const dirLogin = createJson?.credentials?.login ?? "";
check("identifiant directeur = nom école @smart-one.pro", /^ecole.*@smart-one\.pro$/.test(dirLogin), dirLogin);
check("mot de passe temporaire fourni", typeof createJson?.credentials?.password === "string" && createJson.credentials.password.length >= 8);
const tempPassword = createJson?.credentials?.password ?? "";
const orgId = createJson?.ecole?.id ?? "";
const dirName = `Directeur ${TAG}`;

// ── F3.2 — Responsable d'un commerce existant : identifiant entité ──
const demoBiz = q(`SELECT id, name FROM organisations WHERE type='BUSINESS' AND deletedAt IS NULL LIMIT 1`)[0];
if (demoBiz) {
  const bizPhone = `+2217780${TAG}00`.slice(0, 13);
  const addRes = await api("/api/superadmin/organisations/responsables", {
    method: "POST",
    jar: adminJar,
    body: { orgId: demoBiz.id, action: "add", name: `Patron Test ${TAG}`, phone: bizPhone, role: "PATRON" },
  });
  const addJson = await addRes.json().catch(() => null);
  const bizLogin = addJson?.credentials?.login ?? "";
  const attendu = `${concatSlug(demoBiz.name)}@smart-one.pro`;
  check(`identifiant patron = nom du commerce ${attendu}`, bizLogin === attendu || bizLogin.startsWith(concatSlug(demoBiz.name)), bizLogin);
}

// ── F2 — Première connexion du directeur ─────────────────────────
console.log("\nF2 — Première connexion directeur");
const dirJar = jar();
const login1 = await api("/api/auth/login", {
  method: "POST",
  jar: dirJar,
  body: { email: dirLogin, password: tempPassword, portal: "ecole" },
});
const login1Json = await login1.json().catch(() => null);
check("connexion OK avec mot de passe temporaire", login1.status === 200, login1Json?.error);
check("mustChangePassword = true", login1Json?.mustChangePassword === true);
check("destination proposée = SON espace /school (pas /organisations)", login1Json?.next === "/school", login1Json?.next);

const pwdRes = await api("/api/auth/password", {
  method: "POST",
  jar: dirJar,
  body: { currentPassword: tempPassword, newPassword: `Nouveau${TAG}!` },
});
const pwdJson = await pwdRes.json().catch(() => null);
check("changement de mot de passe accepté", pwdRes.status === 200, pwdJson?.error);
check("après changement → arrivée directe /school", pwdJson?.next === "/school", pwdJson?.next);

const login2 = await api("/api/auth/login", {
  method: "POST",
  jar: dirJar,
  body: { email: dirLogin, password: `Nouveau${TAG}!`, portal: "ecole" },
});
const login2Json = await login2.json().catch(() => null);
check("re-connexion avec le nouveau mot de passe → /school", login2.status === 200 && login2Json?.next === "/school", login2Json?.next ?? login2Json?.error);

// Page /changer-mot-de-passe accessible et non bouclante
const cpPage = await fetch(`${BASE}/changer-mot-de-passe`, { headers: { Cookie: dirJar.header() }, redirect: "manual" });
check("page changer-mot-de-passe : déjà changé → redirection espace", [302, 307].includes(cpPage.status), String(cpPage.headers.get("location") ?? ""));

// ── Données de l'école : classe, élève, tuteur, scans ────────────
const dirJar2 = jar();
await api("/api/auth/login", { method: "POST", body: { email: dirLogin, password: `Nouveau${TAG}!`, portal: "ecole" }, jar: dirJar2 });
const classeRes = await api("/api/school/classes", { method: "POST", jar: dirJar2, body: { orgId, name: "CI A" } });
const classeJson = await classeRes.json().catch(() => null);
const classeId = classeJson?.classe?.id ?? classeJson?.id ?? null;
check("classe créée", classeRes.status === 201 || classeRes.status === 200, classeJson?.error);

const eleveRes = await api("/api/school/eleves", {
  method: "POST",
  jar: dirJar2,
  body: {
    orgId, classeId, firstName: "Fatou", lastName: `Niang${TAG}`, sexe: "F", photoUrl: PHOTO,
    tuteurs: [{ name: `Mère ${TAG}`, phone: `+2217755${TAG}00`.slice(0, 13), relation: "MERE", photoUrl: PHOTO }],
  },
});
const eleveJson = await eleveRes.json().catch(() => null);
const eleveId = eleveJson?.eleve?.id ?? null;
check("élève créé avec tuteur", [200, 201].includes(eleveRes.status), eleveJson?.error ?? eleveJson?.eleve?.carteCode);

// Scans insérés directement (journal unifié) pour prouver la suppression.
const eleveRow = eleveId ? q(`SELECT id, carteCode FROM eleves WHERE id='${eleveId}'`)[0] : null;
if (eleveRow) {
  run(
    `INSERT INTO scans (id, organisationId, uniteId, direction, sujetType, sujetId, personName, result, method, serverTime, deviceMeta, createdAt)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    `scan-test-${TAG}`, orgId, classeId, "ENTRY", "ELEVE", eleveRow.id, "Fatou", "ACCEPTED", "QR_CARTE",
    new Date().toISOString(), "{}", new Date().toISOString()
  );
}
const scansAvant = q(`SELECT COUNT(*) AS n FROM scans WHERE organisationId='${orgId}'`)[0]?.n ?? 0;
check("scans présents avant purge", scansAvant > 0, `${scansAvant} scan(s)`);

// ── F1 — Corbeille puis SUPPRESSION DÉFINITIVE ───────────────────
console.log("\nF1 — Corbeille : suppression définitive immédiate et totale");
const trashRes = await api("/api/superadmin/ecoles", { method: "POST", jar: adminJar, body: { orgId, action: "trash" } });
check("école mise en corbeille", trashRes.status === 200, (await trashRes.json().catch(() => null))?.error);
const trashList = await api("/api/superadmin/ecoles?view=trash", { jar: adminJar });
check("corbeille liste l'école avec jours restants", (await trashList.json().catch(() => null))?.ecoles?.some((e) => e.id === orgId && e.joursRestants === 30));

const purgeRes = await api("/api/superadmin/ecoles", {
  method: "POST",
  jar: adminJar,
  body: { orgId, action: "purge", confirmName: nomEcole },
});
const purgeJson = await purgeRes.json().catch(() => null);
check("suppression définitive acceptée", purgeRes.status === 200, purgeJson?.error);

const gone = (table, where) => (q(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0]?.n ?? 0) === 0;
check("organisation supprimée", gone("organisations", `id='${orgId}'`));
check("classes supprimées", gone("unites", `organisationId='${orgId}'`));
check("élèves supprimés", gone("eleves", `organisationId='${orgId}'`));
check("tuteurs supprimés", gone("tuteurs", `eleveId='${eleveId}'`));
check("SCANS supprimés (journal, preuves comprises)", gone("scans", `organisationId='${orgId}'`));
check("logs d'administration supprimés", gone("ActionLog", `orgId='${orgId}'`));
check("logs de connexion supprimés", gone("LoginLog", `orgId='${orgId}'`));
check("membres supprimés", gone("membres_organisation", `organisationId='${orgId}'`));
const dirCompte = q(`SELECT id, blocked FROM User WHERE email='${dirLogin}'`)[0];
check("compte directeur orphelin SUPPRIMÉ définitivement", !dirCompte, dirCompte ? `encore présent (blocked=${dirCompte.blocked})` : "supprimé");
const tuteurCompte = q(`SELECT id FROM User WHERE name='Mère ${TAG}'`)[0];
check("compte parent orphelin supprimé", !tuteurCompte);

// Purge sans corbeille refusée (confirmation obligatoire + passage par la corbeille)
const demoSchool = q(`SELECT id FROM organisations WHERE type='SCHOOL' AND deletedAt IS NULL LIMIT 1`)[0];
check(
  "purge refusée tant que l'école n'est pas en corbeille",
  demoSchool ? (await api("/api/superadmin/ecoles", { method: "POST", jar: adminJar, body: { orgId: demoSchool.id, action: "purge", confirmName: "x" } })).status === 409 : true
);

// ── Nettoyage des données de test résiduelles ────────────────────
const testUserIds = q(
  `SELECT id FROM User WHERE name LIKE '%${TAG}%' OR email LIKE '%${TAG}%' OR name LIKE 'Patron Test %'`
).map((u) => u.id);
for (const uid of testUserIds) {
  run(`DELETE FROM Session WHERE userId='${uid}'`);
  run(`DELETE FROM Notification WHERE userId='${uid}'`);
  run(`DELETE FROM LoginLog WHERE userId='${uid}'`);
  run(`DELETE FROM membres_organisation WHERE userId='${uid}'`);
  run(`DELETE FROM User WHERE id='${uid}'`);
}
run(`DELETE FROM membres_organisation WHERE organisationId IN (SELECT id FROM organisations WHERE name='${nomEcole}')`);
run(`DELETE FROM organisations WHERE name='${nomEcole}'`);
console.log("\nNettoyage effectué.");

sql.close();
console.log(`\n════════════════════════════════════`);
console.log(`Résultat : ${passed} réussis, ${failed} échoués`);
if (failed > 0) process.exit(1);
