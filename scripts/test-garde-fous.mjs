// Tests des garde-fous numéro de téléphone + purge élève+parents.
// Prérequis : serveur dev sur localhost:3000, scénario seed (parent.test@smartone.dev DIRECTEUR).
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const BASE = "http://localhost:3000";
let cookie = "";

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers ?? {}) },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const c of setCookie) {
    const [pair] = c.split(";");
    const [k, v] = pair.split("=");
    if (k === "smartone_session") cookie = `${k}=${v}`;
  }
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: Boolean(cond), detail });
  console.log(`${cond ? "✅" : "❌"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const PHOTO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function main() {
  // 0) Login DIRECTEUR
  const login = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "parent.test@smartone.dev", password: "Test2026!" }),
  });
  check("login DIRECTEUR", login.status === 200, `status=${login.status}`);

  const orgs = await api("/api/core/organisations");
  const school = orgs.json?.organisations?.find((o) => o.organisation.type === "SCHOOL");
  if (!school) throw new Error("école de test absente");
  const orgId = school.organisation.id;

  const elevesRes = await api(`/api/school/eleves?orgId=${orgId}`);
  const eleves = elevesRes.json?.eleves ?? [];
  const aissatou = eleves.find((e) => e.carteCode === "ELV-TEST01");
  if (!aissatou) throw new Error("élève Aissatou absente");
  check("élève de test présente", Boolean(aissatou), `${eleves.length} élève(s)`);

  const classesRes = await api(`/api/school/classes?orgId=${orgId}`);
  const classeId = classesRes.json?.classes?.[0]?.id;
  if (!classeId) throw new Error("classe absente");

  // ── Test 1 : numéro déjà titulaire d'un compte → 409 needsConfirmation ──
  const t1 = await api("/api/school/tuteurs", {
    method: "POST",
    body: JSON.stringify({ orgId, eleveId: aissatou.id, name: "Doublon Test", phone: "+221770000099", relation: "TUTEUR", photoUrl: PHOTO }),
  });
  check("garde-fou 409 sur numéro existant", t1.status === 409 && t1.json?.needsConfirmation?.name === "Parent Test", `status=${t1.status}`);

  // ── Test 2 : confirmReuse=true → rattachement explicite accepté ──
  const t2 = await api("/api/school/tuteurs", {
    method: "POST",
    body: JSON.stringify({ orgId, eleveId: aissatou.id, name: "Doublon Test", phone: "+221770000099", relation: "TUTEUR", photoUrl: PHOTO, confirmReuse: true }),
  });
  check("confirmReuse accepte le rattachement", t2.status === 201, `status=${t2.status}`);
  if (t2.status === 201 && t2.json?.tuteur?.id) {
    await api(`/api/school/tuteurs?orgId=${orgId}&id=${t2.json.tuteur.id}`, { method: "DELETE" });
  }

  // ── Test 3 : au-delà de MAX_TUTEURS_PAR_NUMERO (4) → 400 ──
  const phoneMax = "+221779990001";
  await db.tuteur.deleteMany({ where: { phone: phoneMax } });
  await db.tuteur.createMany({
    data: [1, 2, 3, 4].map((i) => ({
      eleveId: aissatou.id,
      name: `Fiche ${i}`,
      phone: phoneMax,
      relation: "TUTEUR",
      photoUrl: PHOTO,
    })),
  });
  const t3 = await api("/api/school/tuteurs", {
    method: "POST",
    body: JSON.stringify({ orgId, eleveId: aissatou.id, name: "Cinquième fiche", phone: phoneMax, relation: "TUTEUR", photoUrl: PHOTO, confirmReuse: true }),
  });
  check("max 4 fiches par numéro → 400", t3.status === 400 && /maximum 4/.test(t3.json?.error ?? ""), `status=${t3.status}`);
  await db.tuteur.deleteMany({ where: { phone: phoneMax } });

  // ── Test 4 : purge élève + parents (orphelin désactivé, parent lié conservé) ──
  const orphan = await db.user.findUnique({ where: { email: "orphan.purge@smartone.dev" } });
  if (orphan) {
    await db.tuteur.deleteMany({ where: { userId: orphan.id } });
    await db.user.delete({ where: { id: orphan.id } });
  }
  await db.eleve.deleteMany({ where: { firstName: "Fatou", lastName: "Purge" } });
  const orphanUser = await db.user.create({
    data: {
      phone: "+221779990002",
      name: "Parent Orphelin",
      email: "orphan.purge@smartone.dev",
      passwordHash: "$2a$10$abcdefghijklmnopqrstuv",
      role: "RESIDENT",
      isVerified: true,
    },
  });
  const fatou = await db.eleve.create({
    data: {
      organisationId: orgId,
      classeId,
      firstName: "Fatou",
      lastName: "Purge",
      sexe: "F",
      carteCode: "ELV-PURGE1",
      tuteurs: { create: { userId: orphanUser.id, name: "Parent Orphelin", phone: "+221779990002", relation: "MERE", photoUrl: PHOTO } },
    },
  });
  const t4 = await api(`/api/school/eleves?orgId=${orgId}&id=${fatou.id}&purge=true`, { method: "DELETE" });
  check(
    "purge élève+parents",
    t4.status === 200 && t4.json?.purged === true && t4.json?.tuteursSupprimes === 1 && t4.json?.comptesDesactives?.[0]?.name === "Parent Orphelin",
    JSON.stringify(t4.json)
  );
  const eleveReste = await db.eleve.findUnique({ where: { id: fatou.id } });
  const orphanApres = await db.user.findUnique({ where: { id: orphanUser.id } });
  check("élève supprimé de la base", eleveReste === null);
  check("compte orphelin désactivé (blocked)", orphanApres?.blocked === true);
  const tuteurReste = await db.tuteur.count({ where: { eleveId: fatou.id } });
  check("fiches tuteur supprimées", tuteurReste === 0);

  // ── Test 5 : POST /eleves avec tuteur dont le numéro a un compte → 409 puis OK ──
  const t5a = await api("/api/school/eleves", {
    method: "POST",
    body: JSON.stringify({
      orgId,
      classeId,
      sexe: "M",
      firstName: "Moussa",
      lastName: "Conflit",
      photoUrl: PHOTO,
      tuteurs: [{ name: "Parent Test", phone: "+221770000099", relation: "PERE", photoUrl: PHOTO }],
    }),
  });
  check("création élève : 409 conflit numéro", t5a.status === 409 && t5a.json?.needsConfirmation?.conflits?.[0]?.name === "Parent Test", `status=${t5a.status}`);
  const t5b = await api("/api/school/eleves", {
    method: "POST",
    body: JSON.stringify({
      orgId,
      classeId,
      sexe: "M",
      firstName: "Moussa",
      lastName: "Conflit",
      photoUrl: PHOTO,
      confirmReuse: true,
      tuteurs: [{ name: "Parent Test", phone: "+221770000099", relation: "PERE", photoUrl: PHOTO }],
    }),
  });
  check("création élève avec confirmReuse → 201", t5b.status === 201, `status=${t5b.status}`);
  if (t5b.status === 201 && t5b.json?.eleve?.id) {
    const tp = await api(`/api/school/eleves?orgId=${orgId}&id=${t5b.json.eleve.id}&purge=true`, { method: "DELETE" });
    check("nettoyage élève de test", tp.status === 200);
  }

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
