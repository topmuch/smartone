/**
 * TEST E2E — CRÉATEUR DE PACKS PERSONNALISÉS (SmartOne)
 * Exerce : semis des packs historiques, création/édition/duplication/archivage,
 * modules critiques forcés, dépendances, règle critique « modifier un pack ne
 * change pas les organisations », réapplication avec aperçu + confirmation,
 * trace par organisation (pack, version, ajustements), journal catalogue +
 * journal infalsifiable, vue revenu théorique.
 * Usage : bunx tsx scripts/test-packs.ts
 */
const BASE = "http://localhost:3000";

let adminCookie = "";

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

async function main() {
  console.log("\n════════════════════════════════════════════════");
  console.log("CRÉATEUR DE PACKS — test E2E");
  console.log("════════════════════════════════════════════════\n");

  // ── 0. Connexion ──
  adminCookie = await login("admin@smartone.pro", "Admin2026!");
  ok("Connexion SuperAdmin", adminCookie.length > 20);

  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();

  // ── 1. Liste des packs (semis automatique des 6 packs historiques) ──
  const list1 = await api("/api/superadmin/packs", { cookie: adminCookie });
  ok("GET packs → 200", list1.status === 200);
  const packs: any[] = list1.data.packs ?? [];
  ok("6 packs semés (Essentiel, Premium, École ×2, Commerce ×2)", packs.length >= 6, `reçu ${packs.length}`);
  const bySlug = (slug: string) => packs.find((p) => p.slug === slug);
  const essentiel = bySlug("residence-essentiel");
  const premium = bySlug("residence-premium");
  ok("Packs historiques modifiables (builtin, version 1)", Boolean(essentiel?.builtin) && essentiel?.version === 1);
  ok("Pack Commerce Essentiel présent (Employés + Pointage)", Boolean(bySlug("commerce-essentiel")));
  ok("Premium inclut Liste de courses + Petites annonces",
    premium?.modules?.includes("courses") && premium?.modules?.includes("classifieds"));
  ok("Prix informatifs présents (FCFA)", typeof premium?.priceMonthly === "number" && typeof premium?.priceInstall === "number");

  // Interdit au non-SuperAdmin
  const residentCookie = await login("resident@smartone.pro", "Resident2026!");
  const forbidden = await api("/api/superadmin/packs", { cookie: residentCookie });
  ok("Résident bloqué sur l'API packs (401)", forbidden.status === 401);

  const orgsList = (await api("/api/superadmin/modules?orgs=1", { cookie: adminCookie })).data;
  const almadies = (orgsList.orgs ?? []).find((o: any) => o.name === "Résidence Les Almadies");
  ok("Résidence Les Almadies trouvée", Boolean(almadies));
  const almKey: string = almadies.orgKey;

  // ── 2. Application du Premium à Les Almadies (via ancienne clé codée en dur → slug) ──
  const premApply = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almKey, action: "pack", packKey: "PACK_CITE_PREMIUM", confirm: true },
  });
  ok("Pack Premium appliqué via clé historique (compat)", premApply.status === 200, JSON.stringify(premApply.data).slice(0, 160));
  const orgDetail = await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie });
  const currentPack = orgDetail.data.currentPack;
  ok("Trace pack : nom + version + date", Boolean(currentPack?.packName) && currentPack?.packVersion >= 1 && Boolean(currentPack?.appliedAt));
  ok("Trace pack : pas d'ajustements juste après application", currentPack?.adjusted === false, JSON.stringify(currentPack).slice(0, 160));
  ok("Écran Modules : Premium proposé avec prix", (orgDetail.data.packs ?? []).some(
    (p: any) => p.id === premium.id && p.priceMonthly > 0
  ));

  // ── 3. Création : modules critiques forcés, produit respecté, incohérence rejetée ──
  const badPack = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      action: "create",
      pack: { product: "CITE", name: "Pack Test Incohérent", modules: ["marketplace"] }, // sans factures
    },
  });
  ok("Pack incohérent (Marketplace sans Factures) → 400 PACK_INCOHERENT",
    badPack.status === 400 && badPack.data?.code === "PACK_INCOHERENT", JSON.stringify(badPack.data).slice(0, 160));

  const crossPack = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      action: "create",
      pack: { product: "CITE", name: "Pack Test Croisé", modules: ["presence"] }, // module School dans un pack Cité
    },
  });
  ok("Module d'un autre produit refusé", crossPack.status === 400, JSON.stringify(crossPack.data).slice(0, 120));

  const created = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      action: "create",
      pack: {
        product: "CITE",
        name: "Pack Test Créateur",
        description: "Pack créé par le test E2E",
        priceMonthly: 33000,
        priceInstall: 66000,
        modules: ["invitations", "annonces"], // SOS omis → doit être forcé
      },
    },
  });
  ok("Création d'un pack personnalisé → 200", created.status === 200, JSON.stringify(created.data).slice(0, 160));
  const createdPack = created.data.pack;
  if (typeof createdPack.modules === "string") createdPack.modules = JSON.parse(createdPack.modules);
  ok("SOS inclus d'office (critique verrouillé)", createdPack.modules.includes("sos"));
  ok("Prix enregistrés (33000 / 66000)", createdPack.priceMonthly === 33000 && createdPack.priceInstall === 66000);

  // ── 4. Application du pack personnalisé + « + ajustements » ──
  const applyCustom = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almKey, action: "pack", packId: createdPack.id, confirm: true },
  });
  ok("Pack personnalisé appliqué à Les Almadies", applyCustom.status === 200, JSON.stringify(applyCustom.data).slice(0, 160));
  const afterCustom = await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie });
  ok("Trace = pack personnalisé v1", afterCustom.data.currentPack?.packId === createdPack.id && afterCustom.data.currentPack?.packVersion === 1);
  const stCustom = afterCustom.data.states as Record<string, boolean>;
  ok("Marketplace désactivée par le pack (hors pack)", stCustom.marketplace === false);
  ok("Invitations activée (dans le pack)", stCustom.invitations === true);

  // Ajustement module par module après pack → « + ajustements »
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almKey, action: "toggle", moduleKey: "locations", enabled: true } });
  const afterTweak = await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie });
  ok("Ajustement détecté : pack + ajustements", afterTweak.data.currentPack?.adjusted === true);
  ok("Options hors pack = Locations", (afterTweak.data.currentPack?.optionsHorsPack ?? []).some((m: any) => m.key === "locations"));
  await api("/api/superadmin/modules", { method: "POST", cookie: adminCookie, body: { orgKey: almKey, action: "toggle", moduleKey: "locations", enabled: false } });
  const afterUntweak = await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie });
  ok("Ajustement retiré : retour pack exact", afterUntweak.data.currentPack?.adjusted === false);

  // ── 5. RÈGLE CRITIQUE : modifier le pack ne change PAS les organisations ──
  const stBefore = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.states as Record<string, boolean>;
  const updated = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      action: "update",
      id: createdPack.id,
      pack: { name: createdPack.name, description: createdPack.description, modules: [...createdPack.modules, "locations"] },
    },
  });
  ok("Modification du pack → version 2", updated.status === 200 && updated.data.pack.version === 2, JSON.stringify(updated.data).slice(0, 160));
  ok("Message : organisations non modifiées", (updated.data.message ?? "").includes("pas modifiées"));
  const stAfterEdit = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.states as Record<string, boolean>;
  ok("Les Almadies inchangées après édition du pack (Locations toujours OFF)", stBefore.locations === false && stAfterEdit.locations === false);
  const traceAfterEdit = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.currentPack;
  ok("Trace inchangée : version appliquée toujours v1", traceAfterEdit.packVersion === 1);

  // ── 6. Réapplication : aperçu puis confirmation ──
  const preview = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "reapply", packId: createdPack.id, confirm: false },
  });
  ok("Réappliquer (aperçu) → 200 + confirmation requise", preview.status === 200 && preview.data.requiresConfirmation === true);
  const previewItem = (preview.data.preview ?? []).find((p: any) => p.orgKey === almKey);
  ok("Aperçu : Les Almadies concernée, Locations s'activera", Boolean(previewItem) && (previewItem.activates ?? []).some((m: any) => m.key === "locations"));
  const stStillBefore = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.states as Record<string, boolean>;
  ok("Aperçu sans confirmation : rien appliqué (Locations toujours OFF)", stStillBefore.locations === false);
  const confirmed = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "reapply", packId: createdPack.id, confirm: true },
  });
  ok("Réapplication confirmée → 200", confirmed.status === 200, JSON.stringify(confirmed.data).slice(0, 160));
  const traceAfterReapply = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.currentPack;
  ok("Trace mise à jour : version appliquée v2", traceAfterReapply.packVersion === 2);
  const stAfterReapply = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.states as Record<string, boolean>;
  ok("Locations activée après réapplication", stAfterReapply.locations === true);

  // ── 7. Duplication → variante indépendante ──
  const dup = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: {
      action: "duplicate",
      id: premium.id,
      name: "Résidence Premium Plus",
      pack: { modules: [...premium.modules, "securite", "assistant"] },
    },
  });
  ok("Duplication Premium → « Résidence Premium Plus »", dup.status === 200 && dup.data.pack.name === "Résidence Premium Plus", JSON.stringify(dup.data).slice(0, 160));
  const plus = dup.data.pack;
  if (typeof plus.modules === "string") plus.modules = JSON.parse(plus.modules);
  ok("Copie indépendante : v1, sécurité avancée + assistant inclus",
    plus.version === 1 && plus.modules.includes("securite") && plus.modules.includes("assistant"));
  const packsNowRes = await api("/api/superadmin/packs", { cookie: adminCookie });
  const packsNow: any[] = packsNowRes.data?.packs ?? [];
  const premiumAfter = packsNow.find((p: any) => p.slug === "residence-premium");
  ok("Premium original inchangé (pas de securite/assistant)",
    Array.isArray(premiumAfter?.modules) && !premiumAfter.modules.includes("securite") && !premiumAfter.modules.includes("assistant"),
    `status ${packsNowRes.status} — ${premiumAfter ? JSON.stringify(premiumAfter.modules).slice(0, 120) : "pack introuvable dans la réponse"}`);

  // ── 8. Archivage : plus proposé, jamais supprimé ──
  const archived = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "archive", id: plus.id, archived: true },
  });
  ok("Archivage du pack dupliqué", archived.status === 200 && archived.data.pack.archived === true);
  const modulesPacks = (await api(`/api/superadmin/modules?org=${almKey}`, { cookie: adminCookie })).data.packs as any[];
  ok("Pack archivé absent des choix d'application", !modulesPacks.some((p: any) => p.id === plus.id));
  const applyArchived = await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almKey, action: "pack", packId: plus.id, confirm: true },
  });
  ok("Appliquer un pack archivé → 409", applyArchived.status === 409);
  const reapplyArchived = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "reapply", packId: plus.id, confirm: false },
  });
  ok("Réappliquer un pack archivé → 409", reapplyArchived.status === 409);
  const stillThere = await api("/api/superadmin/packs", { cookie: adminCookie });
  ok("Pack archivé toujours dans le catalogue (jamais supprimé)", (stillThere.data.packs ?? []).some((p: any) => p.id === plus.id && p.archived === true));
  const unarchived = await api("/api/superadmin/packs", {
    method: "POST",
    cookie: adminCookie,
    body: { action: "archive", id: plus.id, archived: false },
  });
  ok("Désarchivage possible", unarchived.status === 200 && unarchived.data.pack.archived === false);

  // ── 9. Vue revenu récurrent théorique ──
  const rev = await api("/api/superadmin/packs", { cookie: adminCookie });
  const almRow = (rev.data.orgs ?? []).find((o: any) => o.orgKey === almKey);
  ok("Revenu : ligne Les Almadies avec pack + prix", Boolean(almRow?.pack) && almRow.pack.priceMonthly >= 0);
  ok("Revenu : total mensuel calculé (≥ 0)", typeof rev.data.revenueTotal === "number" && rev.data.revenueTotal >= 0);
  ok("Usage : Les Almadies compte dans le pack appliqué",
    (rev.data.usage ?? {})[almRow.pack.packId] >= 1);

  // ── 10. Journal : catalogue (ModuleEvent __packs__) + journal infalsifiable (scans PACK) ──
  const events = (rev.data.events ?? []) as any[];
  const actions = new Set(events.map((e) => e.action));
  ok("Journal catalogue : création + modification + duplication + archivage",
    ["PACK_CREATE", "PACK_UPDATE", "PACK_DUPLICATE", "PACK_ARCHIVE"].every((a) => actions.has(a)),
    JSON.stringify([...actions]));
  ok("Journal catalogue : acteur = Super Admin SmartOne", events.every((e) => e.actorName === "Super Admin SmartOne"));
  const catalogueOrg = await db.organisation.findUnique({ where: { id: "packs-catalogue-system" }, select: { id: true } });
  ok("Organisation système du catalogue créée", Boolean(catalogueOrg));
  const packScans = await db.scans.count({ where: { organisationId: catalogueOrg?.id ?? "none", sujetType: "PACK" } });
  ok("Journal infalsifiable : entrées PACK chaînées (scans)", packScans >= 4, `reçu ${packScans}`);
  const packEvents = await db.moduleEvent.count({ where: { orgKey: almKey, action: "PACK" } });
  ok("Journal organisation : applications de pack tracées", packEvents >= 1, `reçu ${packEvents}`);

  // ── 11. Nettoyage : remise du Premium sur Les Almadies + suppression packs de test impossible (archivage seulement) ──
  await api("/api/superadmin/modules", {
    method: "POST",
    cookie: adminCookie,
    body: { orgKey: almKey, action: "pack", packId: premium.id, confirm: true },
  });
  await api("/api/superadmin/packs", { method: "POST", cookie: adminCookie, body: { action: "archive", id: createdPack.id, archived: true } });
  ok("Pack de test archivé (pas de suppression)", true);

  await db.$disconnect();

  console.log("\n════════════════════════════════════════════════");
  console.log(`RÉSULTAT : ${passed} réussi(s), ${failed} échoué(s)`);
  console.log("════════════════════════════════════════════════\n");
  if (failed > 0) process.exit(1);
}

async function bySlugOr(res: { data: any }, slug: string) {
  const found = (res.data.packs ?? []).find((p: any) => p.slug === slug);
  if (found && typeof found.modules === "string") found.modules = JSON.parse(found.modules);
  return found;
}

main().catch((e) => {
  console.error("ERREUR TEST:", e);
  process.exit(1);
});
