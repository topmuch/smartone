// Tests end-to-end du nouveau système écoles : création, identifiants,
// changement de mot de passe forcé, comptes enseignant/gardien, suspension,
// corbeille 30 j, régénération, logs.
// Prérequis : serveur dev sur localhost:3000 + admin de démo (seed).
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3000";
const results = [];

function check(name, cond, detail = "") {
  results.push({ name, ok: Boolean(cond) });
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
}

function jar() {
  let cookie = "";
  return {
    async api(path, opts = {}) {
      const res = await fetch(BASE + path, {
        ...opts,
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers ?? {}) },
      });
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [pair] = c.split(";");
        if (pair.startsWith("smartone_session=")) cookie = pair;
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json };
    },
  };
}

const stamp = String(Date.now()).slice(-6); // numérique uniquement (téléphones)

async function main() {
  const admin = jar();

  // ── 1) Login superadmin ──
  const l = await admin.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "admin@smartone.pro", password: "Admin2026!" }) });
  check("login superadmin", l.status === 200, `status=${l.status}`);

  // ── 2) Création de l'école ──
  const nom = `Ecole Test ${stamp}`;
  const phoneDir = `+2217712${stamp.replace(/\D/g, "").padEnd(4, "7").slice(0, 4)}`;
  const c = await admin.api("/api/superadmin/ecoles", {
    method: "POST",
    body: JSON.stringify({ name: nom, ville: "Dakar", contactPhone: "+221338000000", contactEmail: "contact@ecole.sn", directeurName: "Monsieur Directeur", directeurPhone: phoneDir }),
  });
  check("création école + identifiants directeur", c.status === 201 && c.json?.credentials?.login?.includes("direction.") && (c.json?.credentials?.password ?? "").length === 10, `login=${c.json?.credentials?.login} pwd=${c.json?.credentials?.password}`);
  const orgId = c.json?.ecole?.id;
  const dirLogin = c.json?.credentials?.login;
  const dirPwd = c.json?.credentials?.password;

  // ── 3) Connexion directeur : mot de passe temporaire + changement forcé ──
  const dir = jar();
  const l2 = await dir.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: dirPwd }) });
  check("connexion directeur (temporaire)", l2.status === 200 && l2.json?.mustChangePassword === true, `status=${l2.status} mustChange=${l2.json?.mustChangePassword}`);
  check("redirection attendue vers changement de mot de passe", l2.json?.next?.startsWith("/school"), l2.json?.next);

  // API bloquée tant que le mot de passe temporaire n'est pas changé
  const blocked = await dir.api(`/api/school/comptes?orgId=${orgId}`);
  check("API bloquée (CHANGE_PASSWORD_REQUIRED)", blocked.status === 403 && blocked.json?.code === "CHANGE_PASSWORD_REQUIRED", `status=${blocked.status}`);

  // Changement du mot de passe
  const newPwd = "Nouveau-2026-fort";
  const ch = await dir.api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword: dirPwd, newPassword: newPwd }) });
  check("changement du mot de passe", ch.status === 200, `status=${ch.status}`);

  // Reconnexion : plus de mustChangePassword
  const dir2 = jar();
  const l3 = await dir2.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: newPwd }) });
  check("reconnexion sans changement requis", l3.status === 200 && l3.json?.mustChangePassword === false && l3.json?.next === "/school", `next=${l3.json?.next}`);
  const l3b = await dir2.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: phoneDir, password: newPwd }) });
  check("connexion par téléphone REFUSÉE pour un compte école (email obligatoire)", l3b.status === 403, `status=${l3b.status}`);

  // ── 4) Création d'un enseignant et d'un gardien par le directeur ──
  const prof = await dir2.api("/api/school/comptes", {
    method: "POST",
    body: JSON.stringify({ orgId, name: "Professeur Ndiaye", role: "ENSEIGNANT", phone: `+2217812${stamp.replace(/\D/g, "").padEnd(4, "3").slice(0, 4)}`, classeId: null }),
  });
  // classe obligatoire → d'abord créer une classe via API classes
  const cl = await dir2.api("/api/school/classes", { method: "POST", body: JSON.stringify({ orgId, name: "6eme-A" }) });
  const classeId = cl.json?.classes?.[cl.json.classes.length - 1]?.id ?? cl.json?.classe?.id;
  check("création d'une classe pour l'enseignant", Boolean(classeId), `classeId=${classeId}`);
  const prof2 = await dir2.api("/api/school/comptes", {
    method: "POST",
    body: JSON.stringify({ orgId, name: "Professeur Ndiaye", role: "ENSEIGNANT", phone: `+2217812${stamp.replace(/\D/g, "").padEnd(4, "3").slice(0, 4)}`, classeId }),
  });
  check("création enseignant (email prenom.nom.nom-ecole + pwd 10)", prof2.status === 201 && /professeur\.ndiaye\./.test(prof2.json?.credentials?.login ?? "") && (prof2.json?.credentials?.password ?? "").length === 10, `login=${prof2.json?.credentials?.login} pwd=${prof2.json?.credentials?.password}`);
  const gardien = await dir2.api("/api/school/comptes", {
    method: "POST",
    body: JSON.stringify({ orgId, name: "Gardien Sow", role: "GARDIEN", phone: `+2217822${stamp.replace(/\D/g, "").padEnd(4, "4").slice(0, 4)}` }),
  });
  check("création gardien (email gardien.nom.nom-ecole)", gardien.status === 201 && /gardien\./.test(gardien.json?.credentials?.login ?? ""), `login=${gardien.json?.credentials?.login}`);
  const profUserId = prof2.json?.compte?.userId;
  const profPwd = prof2.json?.credentials?.password;
  const profLogin = prof2.json?.credentials?.login;

  // ── 5) Connexion enseignant → changement forcé → espace MA CLASSE ──
  const profJar = jar();
  const lp = await profJar.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: profPwd }) });
  check("connexion enseignant + mustChangePassword", lp.status === 200 && lp.json?.mustChangePassword === true, `next=${lp.json?.next}`);
  await profJar.api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword: profPwd, newPassword: "Classe-2026-x" }) });
  const lprof = jar();
  const lp2 = await lprof.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: "Classe-2026-x" }) });
  check("enseignant routé vers /school/enseignant", lp2.json?.next === "/school/enseignant", `next=${lp2.json?.next}`);
  const maClasse = await lprof.api(`/api/school/ma-classe?orgId=${orgId}`);
  check("espace enseignant : sa classe seulement", maClasse.status === 200 && maClasse.json?.classe?.name === "6eme-A", `classe=${maClasse.json?.classe?.name} eleves=${maClasse.json?.eleves?.length}`);

  // L'enseignant NE PEUT PAS créer de comptes (DIRECTEUR requis)
  const noCreate = await lprof.api("/api/school/comptes", { method: "POST", body: JSON.stringify({ orgId, name: "X", role: "GARDIEN", phone: "+221779990099" }) });
  check("enseignant bloqué sur la gestion des comptes", noCreate.status === 403, `status=${noCreate.status}`);

  // ── 6) Suspension immédiate ──
  const susp = await dir2.api("/api/school/comptes", { method: "PATCH", body: JSON.stringify({ orgId, userId: profUserId, action: "suspend" }) });
  check("suspension enseignant", susp.status === 200 && susp.json?.statut === "SUSPENDU");
  const lsusp = jar();
  const lsuspRes = await lsusp.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: "Classe-2026-x" }) });
  check("compte suspendu → connexion refusée", lsuspRes.status === 403, `status=${lsuspRes.status}`);
  const react = await dir2.api("/api/school/comptes", { method: "PATCH", body: JSON.stringify({ orgId, userId: profUserId, action: "reactivate" }) });
  check("réactivation enseignant", react.status === 200);

  // ── 7) Régénération du mot de passe du directeur (par le superadmin) ──
  const regen = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "regen" }) });
  check("régénération identifiants directeur", regen.status === 200 && (regen.json?.credentials?.password ?? "").length === 10);
  const lold = jar();
  const loldRes = await lold.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: newPwd }) });
  check("ancien mot de passe directeur invalide immédiatement", loldRes.status === 401, `status=${loldRes.status}`);
  const dir3 = jar();
  const lnew = await dir3.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: regen.json?.credentials?.password }) });
  check("nouveau mot de passe directeur + changement requis", lnew.status === 200 && lnew.json?.mustChangePassword === true);

  // ── 8) Corbeille compte enseignant (trash → restore) ──
  await dir3.api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword: regen.json?.credentials?.password, newPassword: "Direct-2026-x" }) });
  const trash = await dir3.api("/api/school/comptes", { method: "PATCH", body: JSON.stringify({ orgId, userId: profUserId, action: "trash" }) });
  check("suppression compte → corbeille", trash.status === 200);
  const ltrash = jar();
  const ltrashRes = await ltrash.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: "Classe-2026-x" }) });
  check("compte en corbeille → connexion refusée", ltrashRes.status === 403, `status=${ltrashRes.status}`);
  const restore = await dir3.api("/api/school/comptes", { method: "PATCH", body: JSON.stringify({ orgId, userId: profUserId, action: "restore" }) });
  check("restauration du compte", restore.status === 200);

  // ── 9) Suspension de l'école (superadmin) ──
  const suspEcole = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "suspend" }) });
  check("suspension de l'école", suspEcole.status === 200 && suspEcole.json?.status === "SUSPENDED");
  const lecole = jar();
  const lecoleRes = await lecole.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: "Direct-2026-x" }) });
  check("école suspendue → connexion refusée avec message clair", lecoleRes.status === 403 && /suspendue/.test(lecoleRes.json?.error ?? ""), lecoleRes.json?.error);
  const reactEcole = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "reactivate" }) });
  check("réactivation de l'école", reactEcole.status === 200);

  // ── 10) Logs ──
  const logsDir = jar();
  await logsDir.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: "Direct-2026-x" }) });
  await logsDir.api("/api/auth/password", { method: "POST", body: JSON.stringify({ currentPassword: "Direct-2026-x", newPassword: newPwd }) });
  const logs = await logsDir.api(`/api/school/logs?orgId=${orgId}`);
  check("logs directeur : connexions visibles", logs.status === 200 && (logs.json?.connexions?.length ?? 0) > 0, `${logs.json?.connexions?.length} connexions`);
  check("logs directeur : actions sensibles visibles", (logs.json?.actions?.length ?? 0) > 0, `${logs.json?.actions?.length} actions`);
  const badPwd = jar();
  await badPwd.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: dirLogin, password: "faux-faux" }) });
  const logs2 = await logsDir.api(`/api/school/logs?orgId=${orgId}&result=echec`);
  check("échecs journalisés (mot de passe faux)", (logs2.json?.connexions?.length ?? 0) > 0);

  // ── 11) Corbeille école : trash → restore → purge ──
  const trashEcole = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "trash" }) });
  check("mise en corbeille de l'école", trashEcole.status === 200 && trashEcole.json?.corbeille === true);
  const trashList = await admin.api("/api/superadmin/ecoles?view=trash");
  check("école visible dans la corbeille avec jours restants", (trashList.json?.ecoles ?? []).some((e) => e.id === orgId && e.joursRestants === 30), `jours=${trashList.json?.ecoles?.find((e) => e.id === orgId)?.joursRestants}`);
  const ltrash2 = jar();
  const ltrash2Res = await ltrash2.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: "Classe-2026-x" }) });
  check("comptes école bloqués en corbeille", ltrash2Res.status === 403);
  const purgeNoConfirm = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "purge" }) });
  check("purge refusée sans taper le nom", purgeNoConfirm.status === 400);
  const restoreEcole = await admin.api("/api/superadmin/ecoles", { method: "POST", body: JSON.stringify({ orgId, action: "restore" }) });
  check("restauration de l'école", restoreEcole.status === 200);
  const lrestore = jar();
  const lrestoreRes = await lrestore.api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: profLogin, password: "Classe-2026-x" }) });
  check("comptes restaurés exactement comme avant", lrestoreRes.status === 200, `status=${lrestoreRes.status}`);

  console.log("\n── Résumé ──");
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? "TOUS LES TESTS PASSENT ✅" : `${failed.length} test(s) en échec ❌`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main()
  .catch((e) => {
    console.error("Erreur de test:", e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
