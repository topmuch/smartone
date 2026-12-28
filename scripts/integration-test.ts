/**
 * Test d'intégration SmartOne — parcours complets résident / gardien / syndic / superadmin.
 * Usage : bun run scripts/integration-test.ts
 */
const BASE = "http://localhost:3000";

let failures = 0;

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  OK  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

type Jar = Map<string, string>;

function cookieHeader(jar: Jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function absorb(jar: Jar, res: Response) {
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const c of setCookie) {
    const [pair] = c.split(";");
    const idx = pair.indexOf("=");
    jar.set(pair.slice(0, idx), pair.slice(idx + 1));
  }
}

async function api(jar: Jar, path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", cookie: cookieHeader(jar), ...(init?.headers ?? {}) },
  });
  absorb(jar, res);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* pas de JSON */
  }
  return { res, body: body as Record<string, unknown> };
}

async function login(jar: Jar, phone: string, name?: string) {
  const otp = await api(jar, "/api/auth/request-otp", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
  const code = otp.body.devCode as string | undefined;
  if (!code) throw new Error(`Pas de devCode pour ${phone}`);
  return api(jar, "/api/auth/verify-otp", {
    method: "POST",
    body: JSON.stringify({ phone, code, name }),
  });
}

async function main() {
  console.log("── 1. Pages publiques ──");
  for (const p of ["/", "/login"]) {
    const res = await fetch(`${BASE}${p}`);
    check(`${p} → 200`, res.status === 200);
  }
  for (const p of ["/app", "/guard", "/manager", "/superadmin"]) {
    const res = await fetch(`${BASE}${p}`, { redirect: "manual" });
    check(`${p} sans session → redirect`, res.status === 307 || res.status === 302);
  }

  console.log("── 2. Résidente Awa (Villa 12, principale) ──");
  const awa: Jar = new Map();
  const loginAwa = await login(awa, "+221776000000");
  check("OTP login résidente", loginAwa.res.status === 200 && loginAwa.body.next === "/app");
  const me = await api(awa, "/api/me");
  check("GET /api/me (Villa 12)", (me.body as { name?: string }).name === "Awa Ndiaye");

  // Invitation livreur 15 min
  const inv = await api(awa, "/api/app/invitations", {
    method: "POST",
    body: JSON.stringify({ type: "DELIVERY", guestName: "Test Glovo Intégration" }),
  });
  const invList = (inv.body as { invitations?: { qrCode: string; type: string }[] }).invitations;
  const delivery = invList?.[0];
  check("Création QR livreur 15 min", !!delivery && delivery.type === "DELIVERY");

  // Notification interne
  const notifs = await api(awa, "/api/notifications");
  check("Notifications accessibles", notifs.res.status === 200 && Array.isArray((notifs.body as { notifications: unknown[] }).notifications));

  // Mode Absent (activé ici, désactivé après les scans gardiens) — contrat: {active}
  const absence = await api(awa, "/api/app/absence", {
    method: "POST",
    body: JSON.stringify({ active: true }),
  });
  check("Activation Mode Absent", absence.res.status === 200);

  // Liste de courses (contrat: 201 + {item})
  const shop = await api(awa, "/api/app/shopping", {
    method: "POST",
    body: JSON.stringify({ name: "Item test intégration", quantity: 2 }),
  });
  check("Ajout liste de courses", shop.res.status === 200 || shop.res.status === 201);
  const created = (shop.body as { item?: { id: string } }).item;
  if (created) {
    await api(awa, `/api/app/shopping?id=${created.id}`, { method: "DELETE" });
  }

  // QR Maison — accès membre
  const maisonCode = (me.body as { memberships?: { logement?: { qrHouseCode?: string } }[] }).memberships?.[0]?.logement?.qrHouseCode;
  check("qrHouseCode présent", !!maisonCode);
  if (maisonCode) {
    const house = await api(awa, `/api/house/${encodeURIComponent(maisonCode)}`);
    check("QR Maison → présence temps réel", house.res.status === 200 && Array.isArray((house.body as { members: unknown[] }).members));
  }

  console.log("── 3. Gardien Cheikh — scan réel ──");
  const guard: Jar = new Map();
  const loginGuard = await login(guard, "+221775550000");
  check("OTP login gardien", loginGuard.res.status === 200 && loginGuard.body.next === "/guard");

  if (delivery) {
    const scan1 = await api(guard, "/api/guard/scan", {
      method: "POST",
      body: JSON.stringify({ code: `SMART1|I:${delivery.qrCode}`, direction: "ENTRY" }),
    });
    const r1 = (scan1.body as { result?: { status: string; alerts?: string[] } }).result;
    check("Scan livreur → AUTHORIZED", r1?.status === "AUTHORIZED");
    check("Alerte Mode Absent clairement retournée", Array.isArray(r1?.alerts) && r1!.alerts!.length > 0);

    const scan2 = await api(guard, "/api/guard/scan", {
      method: "POST",
      body: JSON.stringify({ code: `SMART1|I:${delivery.qrCode}`, direction: "ENTRY" }),
    });
    check("Re-scan usage unique → DENIED", (scan2.body as { result?: { status: string } }).result?.status === "DENIED");
  }

  const scanBad = await api(guard, "/api/guard/scan", {
    method: "POST",
    body: JSON.stringify({ code: "SMART1|I:INV-000000", direction: "ENTRY" }),
  });
  check("Code inconnu → DENIED", (scanBad.body as { result?: { status: string } }).result?.status === "DENIED");

  // Désactivation du Mode Absent (fin du test alerte sécurité)
  await api(awa, "/api/app/absence", { method: "POST", body: JSON.stringify({ active: false }) });

  const expected = await api(guard, "/api/guard/expected");
  check("Attendus du jour", expected.res.status === 200 && Array.isArray((expected.body as { invitations: unknown[] }).invitations));
  const history = await api(guard, "/api/guard/history?limit=5");
  check("Historique scans", history.res.status === 200 && Array.isArray((history.body as { scans: unknown[] }).scans));

  console.log("── 4. Syndic Moussa (manager) ──");
  const mgr: Jar = new Map();
  const loginMgr = await login(mgr, "+221771234567");
  check("OTP login syndic", loginMgr.res.status === 200 && loginMgr.body.next === "/manager");
  const stats = await api(mgr, "/api/manager/stats");
  check("Statistiques entrées 7j", stats.res.status === 200 || stats.res.status === 201);
  const residents = await api(mgr, "/api/manager/residents");
  check("Liste résidents", residents.res.status === 200);

  // Publier une annonce (notifie réellement les résidents) — contrat: 201 + {id, notified}
  const ann = await api(mgr, "/api/manager/announcements", {
    method: "POST",
    body: JSON.stringify({ title: "Test intégration SmartOne", content: "Contenu de test — sera supprimé.", pinned: false }),
  });
  check("Publication annonce", ann.res.status === 200 || ann.res.status === 201);
  const annId = (ann.body as { id?: string }).id;
  if (annId) {
    await api(mgr, `/api/manager/announcements?id=${annId}`, { method: "DELETE" });
  }

  console.log("── 5. Superadmin ──");
  const sa: Jar = new Map();
  const loginSa = await login(sa, "+221770000000");
  check("OTP login superadmin", loginSa.res.status === 200 && loginSa.body.next === "/superadmin");
  const residences = await api(sa, "/api/superadmin/residences");
  check("Liste résidences", residences.res.status === 200 && Array.isArray((residences.body as { residences?: unknown[] }).residences));

  // Création résidence + suppression — contrat: 201 + {id, joinCode}
  const newRes = await api(sa, "/api/superadmin/residences", {
    method: "POST",
    body: JSON.stringify({ name: "Résidence Test Intégration", neighborhood: "Yoff", address: "Route de l'aéroport" }),
  });
  const createdRes = (newRes.body as { id?: string; joinCode?: string });
  check("Création résidence avec joinCode", !!createdRes?.joinCode);
  if (createdRes?.id) {
    const del = await api(sa, `/api/superadmin/residences?id=${createdRes.id}`, { method: "DELETE" });
    check("Suppression résidence vide", del.res.status === 200 || del.res.status === 201);
  }

  console.log("── 6. Sécurité : cloisonnement des rôles ──");
  const guardTriesManagerApi = await api(guard, "/api/manager/stats");
  check("Gardien bloqué sur API syndic (401)", guardTriesManagerApi.res.status === 401);
  const resTriesGuardApi = await api(awa, "/api/guard/scan", {
    method: "POST",
    body: JSON.stringify({ code: "x", direction: "ENTRY" }),
  });
  check("Résident bloqué sur scan gardien (401)", resTriesGuardApi.res.status === 401);

  console.log(failures === 0 ? "\nTOUS LES TESTS PASSENT" : `\n${failures} TEST(S) EN ÉCHEC`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
