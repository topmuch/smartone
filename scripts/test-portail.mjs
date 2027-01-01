// Test du rejet par portail : un compte école est refusé sur la page commerce,
// l'entrée admin est réservée aux superadmins, et l'entrée dédiée route
// directement dans l'espace du compte (un seul espace correspondant).
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3000";
const results = [];

function check(name, cond, detail = "") {
  results.push({ name, ok: Boolean(cond) });
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
}

async function login(email, password, portal) {
  const res = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, portal }),
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

async function main() {
  const stamp = String(Date.now()).slice(-6);

  // Création d'une école de test par le superadmin
  const adminRes = await login("admin@smartone.pro", "Admin2026!", "admin");
  check("login admin via portail admin", adminRes.status === 200, `status=${adminRes.status}`);
  const cookie = adminRes.json ? "" : ""; // non utilisé — fetch sans cookie pour création
  const createRes = await fetch(BASE + "/api/superadmin/ecoles", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ name: `Ecole Portail ${stamp}`, ville: "Dakar", directeurName: "Directeur Portail", directeurPhone: `+2217812${stamp.slice(0, 4)}` }),
  });
  // La création nécessite la session admin — refaire le login avec cookie :
  let adminCookie = "";
  const loginAgain = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@smartone.pro", password: "Admin2026!", portal: "admin" }),
  });
  for (const c of loginAgain.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(";");
    if (pair.startsWith("smartone_session=")) adminCookie = pair;
  }
  const created = await fetch(BASE + "/api/superadmin/ecoles", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: adminCookie },
    body: JSON.stringify({ name: `Ecole Portail ${stamp}`, ville: "Dakar", directeurName: "Directeur Portail", directeurPhone: `+2217812${stamp.slice(0, 4)}` }),
  });
  const cj = await created.json().catch(() => null);
  check("école de test créée", created.status === 201, `login=${cj?.credentials?.login}`);
  const dirLogin = cj?.credentials?.login;
  const dirPwd = cj?.credentials?.password;
  void cookie;

  // 1) Compte école sur la page COMMERCE → rejeté avec suggestion
  const r1 = await login(dirLogin, dirPwd, "commerce");
  check("compte école refusé sur portail commerce", r1.status === 403 && /Commerce \(Smart Business\)/.test(r1.json?.error ?? "") && /École/.test(r1.json?.error ?? ""), r1.json?.error);

  // 2) Compte école sur la page RÉSIDENT → rejeté
  const r2 = await login(dirLogin, dirPwd, "resident");
  check("compte école refusé sur portail résident", r2.status === 403, `status=${r2.status}`);

  // 3) Compte école sur la page ÉCOLE → accepté, arrivée directe sur /school
  const r3 = await login(dirLogin, dirPwd, "ecole");
  check("compte école accepté sur portail école → /school", r3.status === 200 && r3.json?.next === "/school", `next=${r3.json?.next}`);

  // 4) Superadmin sur la page ÉCOLE → rejeté (admin uniquement)
  const r4 = await login("admin@smartone.pro", "Admin2026!", "ecole");
  check("superadmin refusé sur portail école", r4.status === 403 && /Utilisez l'entrée : Admin/.test(r4.json?.error ?? ""), r4.json?.error);

  // 5) Superadmin sur portail admin → OK
  const r5 = await login("admin@smartone.pro", "Admin2026!", "admin");
  check("superadmin accepté sur portail admin", r5.status === 200, `status=${r5.status}`);

  // 6) Connexion générale (sans portail) → routage classique
  const r6 = await login(dirLogin, dirPwd, undefined);
  check("portail général inchangé (routage classique)", r6.status === 200 && r6.json?.next === "/school", `next=${r6.json?.next}`);

  // 7) PORTAL_MISMATCH journalisé
  const mismatch = await db.loginLog.findFirst({ where: { reason: "PORTAL_MISMATCH" }, orderBy: { createdAt: "desc" } });
  check("PORTAL_MISMATCH journalisé", Boolean(mismatch), `compte=${mismatch?.userName}`);

  // Nettoyage : bloquer le directeur de test (pas de vraie école nécessaire)
  const u = await db.user.findUnique({ where: { email: dirLogin } });
  if (u) {
    await db.tuteur.deleteMany({ where: { userId: u.id } });
    await db.membreOrganisation.deleteMany({ where: { userId: u.id } });
    await db.session.deleteMany({ where: { userId: u.id } });
    const org = await db.organisation.findUnique({ where: { id: cj?.ecole?.id }, select: { id: true } });
    if (org) {
      await db.unite.deleteMany({ where: { organisationId: org.id } });
      await db.organisation.delete({ where: { id: org.id } });
    }
    await db.user.delete({ where: { id: u.id } });
    console.log("école de test nettoyée");
  }

  console.log("\n── Résumé ──");
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? "TOUS LES TESTS PASSENT ✅" : `${failed.length} test(s) en échec ❌`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main()
  .catch((e) => { console.error("Erreur:", e); process.exit(1); })
  .finally(() => db.$disconnect());
