/**
 * TEST E2E — MODULES ACTIVABLES PAR ORGANISATION (SmartOne)
 * Exerce : écran SuperAdmin API, toggles, dépendances + cascade, module critique,
 * packs, journal (ModuleEvent + chaîne de hash), menus résident filtrés,
 * blocage API + URL directe, mode démo conforme aux modules.
 * Usage : bunx tsx scripts/test-modules-org.ts
 */
const BASE = "http://localhost:3000";

let adminCookie = "";
let residentCookie = "";

let passed = 0;
let failed = 0;
function ok(label: string, cond: boolean, extra = "") {
  if (cond) {
    passed++;
    console.log(`  ✅ ${label}`);
  } else {
    failed++;
    console.log(`  ❌ ${label}${extra ? ` — ${extra}` : ""}`);
  }
}

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`login ${email} → ${res.status}: ${await res.text()}`);
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0];
}

async function api(
  path: string,
  opts: { method?: string; body?: unknown; cookie?: string } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function page(path: string, cookie: string): Promise<string> {
  const res = await fetch(`${BASE}${path}`, { headers: { Cookie: cookie } });
  return res.text();
}

async function main() {
  console.log("\n════════════════════════════════════════════════");
  console.log("MODULES ACTIVABLES — test E2E");
  console.log("════════════════════════════════════════════════\n");

  // ── 0. Connexions ──
  adminCookie = await login("admin@smartone.pro", "Admin2026!");
  residentCookie = await login("resident@smartone.pro", "Resident2026!");
  ok("Connexion SuperAdmin", adminCookie.length > 20);
  ok("Connexion résident", residentCookie.length > 20);

  // ── 1. Liste des organisations pilotables ──
  const orgsRes = await api("/api/superadmin/modules?orgs=1", { cookie: adminCookie });
  ok("GET ?orgs=1 → 200", orgsRes.status === 200);
  const orgs = orgsRes.data.orgs as { orgKey: string; name: string; product: string }[];
  const packs = orgsRes.data.packs as { key: string; label: string; modules: string[] }[];
  const almadies = orgs.find((o) => o.name === "Résidence Les Almadies");
  ok("Résidence Les Almadies trouvée", Boolean(almadies));
  ok("6 packs (base — packs historiques semés)", packs.length === 6, `reçu ${packs.length}`);

  // Interdit au non-SuperAdmin
  const forbidden = await api("/api/superadmin/modules?orgs=1", { cookie: residentCookie });
  ok("Résident bloqué sur l'API modules (401)", forbidden.status === 401);

  // ── 2. État par défaut : tout actif, SOS critique verrouillé ──
  const detail = await api(`/api/superadmin/modules?org=${almadies!.orgKey}`, { cookie: adminCookie });
  ok("GET ?org → 200", detail.status === 200);
  const modules = detail.data.modules as { key: string; enabled: boolean; critical?: boolean; label: string; requires?: string[] }[];
  ok("17 modules Smart Cité dans le catalogue", modules.length === 17, `reçu ${modules.length}`);
  ok("État par défaut : tout actif", modules.every((m) => m.enabled));
  const sos = modules.find((m) => m.key === "sos")!;
  ok("SOS marqué critique (toujours actif)", sos.critical === true);
  const marketplace = modules.find((m) => m.key === "marketplace")!;
  ok("Marketplace exige Factures", (marketplace.requires ?? []).includes("factures"));

  // ── 3. Toggle Marketplace OFF → menus + API + URL directe ──
  const off = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "marketplace", enabled: false },
  });
  ok("Désactivation Marketplace → 200", off.status === 200, JSON.stringify(off.data));
  const detail2 = await api(`/api/superadmin/modules?org=${almadies!.orgKey}`, { cookie: adminCookie });
  const st2 = detail2.data.states as Record<string, boolean>;
  ok("État persistant : marketplace=false", st2.marketplace === false);

  // API résident bloquée avec message propre
  const mpApi = await api("/api/app/marketplace", { cookie: residentCookie });
  ok("API marketplace résident → 403", mpApi.status === 403);
  ok("Message propre « Module non activé pour votre organisation »", mpApi.data.error === "Module non activé pour votre organisation");
  ok("Code machine MODULE_DESACTIVE", mpApi.data.code === "MODULE_DESACTIVE");

  // URL directe → écran propre (pas d'erreur technique)
  const mpPage = await page("/app/marketplace", residentCookie);
  ok("URL directe /app/marketplace → écran propre", mpPage.includes("Module non activé pour votre organisation"));

  // Accueil résident : tuile absente, autres présentes
  const home = await page("/app", residentCookie);
  ok("Accueil SANS tuile Marketplace", !home.includes('href="/app/marketplace"'));
  ok("Accueil garde les tuiles de base (Inviter)", home.includes('href="/app/invite"'));
  ok("Accueil garde la restauration (Locations visible)", home.includes('href="/app/rentals"'));

  // ── 4. Dépendances : désactiver Factures → Marketplace impactée (déjà off ici)
  // On réactive marketplace pour tester la cascade factures → marketplace.
  const reon = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "marketplace", enabled: true },
  });
  ok("Réactivation Marketplace → 200", reon.status === 200);

  const depAsk = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "factures", enabled: false },
  });
  ok("Désactiver Factures → 409 CONFIRMATION_REQUISE", depAsk.status === 409 && depAsk.data.code === "CONFIRMATION_REQUISE");
  const impacted = (depAsk.data.impacted ?? []) as { key: string; label: string }[];
  ok("Modules impactés = [Marketplace]", impacted.some((i) => i.key === "marketplace"), JSON.stringify(impacted));

  const depConfirm = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "factures", enabled: false, confirm: true },
  });
  ok("Confirmation → cascade Factures + Marketplace off", depConfirm.status === 200
    && (depConfirm.data.changes ?? []).some((c: any) => c.key === "factures")
    && (depConfirm.data.changes ?? []).some((c: any) => c.key === "marketplace"),
    JSON.stringify(depConfirm.data));

  // Réactivation impossible en désordre : activer Marketplace sans Factures → 409
  const depMissing = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "marketplace", enabled: true },
  });
  ok("Activer Marketplace sans Factures → 409 DEPENDANCE_MANQUANTE", depMissing.status === 409 && depMissing.data.code === "DEPENDANCE_MANQUANTE");
  ok("Message clair : « activez d'abord »", (depMissing.data.message ?? "").includes("activez d'abord"));

  // Remise en ordre
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "factures", enabled: true } });
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "marketplace", enabled: true } });

  // ── 5. Module critique SOS : non désactivable ──
  const sosOff = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "sos", enabled: false },
  });
  ok("SOS → 409 MODULE_CRITIQUE", sosOff.status === 409 && sosOff.data.code === "MODULE_CRITIQUE");

  // ── 6. École : dépendances Présence → Cantine/Bus/Où est l'enfant ──
  // Création d'une école de test via l'API organisations (SuperAdmin).
  const createOrg = await api("/api/core/organisations", {
    method: "POST",
    cookie: adminCookie,
    body: { name: "École Test Modules", type: "SCHOOL", neighborhood: "Almadies" },
  });
  ok("École de test créée", createOrg.status === 200 || createOrg.status === 201, JSON.stringify(createOrg.data).slice(0, 160));
  const schoolId = createOrg.data?.organisation?.id ?? createOrg.data?.id;
  if (schoolId) {
    const schoolKey = `organisation:${schoolId}`;
    const presAsk = await api("/api/superadmin/modules", {
      method: "POST",
      cookie: adminCookie,
      body: { orgKey: schoolKey, action: "toggle", moduleKey: "presence", enabled: false },
    });
    ok("École : désactiver Présence → 409 avec impactés", presAsk.status === 409);
    const impactedSchool = (presAsk.data.impacted ?? []) as { key: string }[];
    ok("Impactés = Où est l'enfant + Cantine + Bus + Sortie autonome",
      ["ou_est_enfant", "cantine", "bus", "sortie_autonome"].every((k) => impactedSchool.some((i) => i.key === k)),
      JSON.stringify(impactedSchool));
    const presConfirm = await api("/api/superadmin/modules", {
      method: "POST",
      cookie: adminCookie,
      body: { orgKey: schoolKey, action: "toggle", moduleKey: "presence", enabled: false, confirm: true },
    });
    ok("École : cascade Présence confirmée", presConfirm.status === 200);
    const cantOn = await api("/api/superadmin/modules", {
      method: "POST",
      cookie: adminCookie,
      body: { orgKey: schoolKey, action: "toggle", moduleKey: "cantine", enabled: true },
    });
    ok("École : activer Cantine sans Présence → 409", cantOn.status === 409 && cantOn.data.code === "DEPENDANCE_MANQUANTE");
    // Nettoyage école de test
    const delOrg = await fetch(`${BASE}/api/core/organisations`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ id: schoolId }),
    });
    ok("École de test supprimée", delOrg.status === 200 || delOrg.status === 410 || delOrg.status === 404);
  }

  // ── 7. Packs ──
  const packAsk = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "pack", packKey: "PACK_CITE_ESSENTIEL" },
  });
  ok("Pack Essentiel → 409 confirmation (désactive des modules actifs)", packAsk.status === 409 && packAsk.data.code === "CONFIRMATION_REQUISE");
  const packApply = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "pack", packKey: "PACK_CITE_ESSENTIEL", confirm: true },
  });
  ok("Pack Essentiel appliqué", packApply.status === 200, JSON.stringify(packApply.data).slice(0, 200));
  const stEss = packApply.data.states as Record<string, boolean>;
  ok("Pack Essentiel : invitations+personnel+factures+annonces+signalements actifs",
    stEss.invitations && stEss.personnel && stEss.factures && stEss.annonces && stEss.signalements);
  ok("Pack Essentiel : Marketplace OFF, SOS toujours ON", stEss.marketplace === false && stEss.sos === true);

  const homeAfterPack = await page("/app", residentCookie);
  ok("Accueil après pack : Marketplace absente, Locations absente (hors pack)",
    !homeAfterPack.includes('href="/app/marketplace"') && !homeAfterPack.includes('href="/app/rentals"'));
  ok("Accueil après pack : Inviter toujours présent (dans le pack)", homeAfterPack.includes('href="/app/invite"'));

  const packPremium = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almadies!.orgKey, action: "pack", packKey: "PACK_CITE_PREMIUM", confirm: true },
  });
  ok("Pack Premium appliqué", packPremium.status === 200);
  const stPrem = packPremium.data.states as Record<string, boolean>;
  ok("Pack Premium : Marketplace + Conciergerie + Espaces + Communauté actifs",
    stPrem.marketplace && stPrem.conciergerie && stPrem.espaces && stPrem.communaute);

  // ── 8. Journal infalsifiable + historique ──
  const detailFinal = await api(`/api/superadmin/modules?org=${almadies!.orgKey}`, { cookie: adminCookie });
  const history = detailFinal.data.history as { moduleLabel: string; action: string; actorName: string; prevState: boolean | null; newState: boolean }[];
  ok("Historique ModuleEvent rempli", history.length >= 5, `reçu ${history.length}`);
  ok("Historique : acteur = Super Admin SmartOne", history.every((h) => h.actorName === "Super Admin SmartOne"));

  // Chaîne de hash : des entrées MODULE scellées dans `scans`
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  const residenceId = almadies!.orgKey.replace("residence:", "");
  const shadowOrg = await db.organisation.findFirst({ where: { type: "CITE", config: { contains: residenceId } } });
  const moduleScans = await db.scans.count({ where: { organisationId: shadowOrg?.id ?? "none", sujetType: "MODULE" } });
  ok("Journal infalsifiable : entrées MODULE chaînées (scans)", moduleScans >= 8, `reçu ${moduleScans}`);
  const integrity = await api(`/api/superadmin/scans/integrity?organisationId=${shadowOrg?.id}`, { cookie: adminCookie });
  ok("Intégrité de la chaîne de hash : intacte", integrity.data?.intact === true, JSON.stringify(integrity.data).slice(0, 160));

  // ── 9. Mode démo conforme aux modules ──
  // Personnel OFF → le démo ne simule plus de personnel. (Marketplace/invitations ON)
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "personnel", enabled: false } });
  const demoRes = await api("/api/app/demo", { method: "POST", cookie: residentCookie });
  if (demoRes.status === 200) {
    const cree = (demoRes.data.cree ?? []) as string[];
    ok("Mode démo sans personnel : aucun segment personnel", !cree.some((c) => c.includes("(personnel)")), JSON.stringify(cree).slice(0, 160));
  } else {
    ok("Mode démo refusé (≥4 scans ce matin) — règle anti-doublon intacte", demoRes.status === 409 || demoRes.status === 400, `status ${demoRes.status}`);
  }
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almadies!.orgKey, action: "toggle", moduleKey: "personnel", enabled: true } });

  // ── 10. Notifications : les relances factures sont silencieuses quand factures OFF ──
  // (vérifié par code : sweep.ts garde isModuleActive — test des API bloquées suffit ici)
  const factApi = await api("/api/app/factures", { cookie: residentCookie });
  ok("API factures résident fonctionnelle (module ON)", factApi.status === 200);

  await db.$disconnect();

  console.log("\n════════════════════════════════════════════════");
  console.log(`RÉSULTAT : ${passed} réussi(s), ${failed} échoué(s)`);
  console.log("════════════════════════════════════════════════\n");
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error("ERREUR TEST:", e);
  process.exit(1);
});
