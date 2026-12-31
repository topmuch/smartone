// ─────────────────────────────────────────────────────────────
// PACKS PERSONNALISÉS — source de vérité en base (PackDef), versionnés,
// archivables, jamais supprimés. Les packs historiques du code sont semés
// ici au premier accès puis deviennent des packs normaux modifiables.
//
// RÈGLE CRITIQUE : un pack est un MODÈLE appliqué à un instant donné.
// Modifier un pack ne change JAMAIS les organisations qui l'utilisent déjà —
// chaque organisation garde sa trace (OrgPack : pack, version, instantané
// des modules, date serveur). Répercuter une modification sur les
// organisations existantes exige l'action explicite « Réappliquer ».
//
// Journalisation : chaque création / modification / duplication / archivage
// est écrit dans ModuleEvent (lisible, écran Packs) ET scellé dans le
// journal infalsifiable `scans` (chaîne de hash, heure serveur) via une
// organisation système dédiée « SmartOne — Catalogue des packs ».
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { appendScan } from "@/core/scan-journal";
import {
  getModuleDef,
  productModules,
  type ModuleDef,
  type ProductType,
} from "@/core/modules-catalog";

// ── ANCIENNES CLÉS CODÉES EN DUR → slugs de la base ────────────
// Compatibilité : le code (et d'anciens scripts) référencent encore les
// clés historiques ; elles sont traduites vers les packs semés en base.
export const LEGACY_PACK_SLUG: Record<string, string> = {
  PACK_CITE_ESSENTIEL: "residence-essentiel",
  PACK_CITE_PREMIUM: "residence-premium",
  PACK_SCHOOL_ESSENTIEL: "ecole-essentiel",
  PACK_SCHOOL_COMPLET: "ecole-complet",
  PACK_BUSINESS_COMPLET: "commerce-complet",
};

// ── SEMIS DES PACKS HISTORIQUES ────────────────────────────────
// Prix informatifs (FCFA) préréglés, modifiables librement dans l'écran
// Packs — aucune facturation automatique n'y est liée.
export const BUILTIN_PACKS_SEED = [
  {
    slug: "residence-essentiel",
    product: "CITE",
    name: "Pack Résidence Essentiel",
    description: "Le nécessaire du quotidien : invitations, personnel, factures, annonces, signalements, SOS.",
    priceMonthly: 25000,
    priceInstall: 50000,
    modules: ["invitations", "personnel", "factures", "annonces", "signalements", "sos"],
  },
  {
    slug: "residence-premium",
    product: "CITE",
    name: "Pack Résidence Premium",
    description:
      "Essentiel + Marketplace, Conciergerie, Espaces communs, Communauté, Liste de courses et Petites annonces.",
    priceMonthly: 45000,
    priceInstall: 100000,
    modules: [
      "invitations", "personnel", "factures", "annonces", "signalements", "sos",
      "marketplace", "conciergerie", "espaces", "communaute", "courses", "classifieds",
    ],
  },
  {
    slug: "ecole-essentiel",
    product: "SCHOOL",
    name: "Pack École Essentiel",
    description: "Présence, Prévenir l'école, Où est l'enfant.",
    priceMonthly: 30000,
    priceInstall: 75000,
    modules: ["presence", "prevenir", "ou_est_enfant"],
  },
  {
    slug: "ecole-complet",
    product: "SCHOOL",
    name: "Pack École Complet",
    description: "Essentiel + Cantine, Bus, Boîte vocale.",
    priceMonthly: 55000,
    priceInstall: 125000,
    modules: ["presence", "prevenir", "ou_est_enfant", "cantine", "bus", "boite_vocale"],
  },
  {
    slug: "commerce-essentiel",
    product: "BUSINESS",
    name: "Pack Commerce Essentiel",
    description: "Employés & boutiques et Pointage — l'essentiel du suivi du personnel.",
    priceMonthly: 15000,
    priceInstall: 25000,
    modules: ["employes", "pointage"],
  },
  {
    slug: "commerce-complet",
    product: "BUSINESS",
    name: "Pack Commerce Complet",
    description: "Employés & boutiques, Pointage, Congés, Paie.",
    priceMonthly: 30000,
    priceInstall: 50000,
    modules: ["employes", "pointage", "conges", "paie"],
  },
] as const;

// ── TYPES ──────────────────────────────────────────────────────
export type PackDefData = {
  id: string;
  slug: string;
  product: ProductType;
  name: string;
  description: string;
  priceMonthly: number;
  priceInstall: number;
  modules: string[];
  version: number;
  archived: boolean;
  builtin: boolean;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type OrgPackTrace = {
  packId: string;
  packSlug: string;
  packName: string;
  packVersion: number;
  packModules: string[];
  appliedByName: string;
  appliedAt: Date;
};

type Actor = { userId: string; name: string };

export function parsePackModules(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function toPackDefData(row: {
  id: string; slug: string; product: string; name: string; description: string;
  priceMonthly: number; priceInstall: number; modules: string; version: number;
  archived: boolean; builtin: boolean; updatedBy: string | null; createdAt: Date; updatedAt: Date;
}): PackDefData {
  return {
    id: row.id,
    slug: row.slug,
    product: row.product as ProductType,
    name: row.name,
    description: row.description,
    priceMonthly: row.priceMonthly,
    priceInstall: row.priceInstall,
    modules: parsePackModules(row.modules),
    version: row.version,
    archived: row.archived,
    builtin: row.builtin,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ── SEMIS IDEMPOTENT ───────────────────────────────────────────
/** Insère les packs historiques manquants — n'écrase JAMAIS un pack déjà
 *  modifié par le SuperAdmin (les packs semés sont devenus modifiables). */
export async function ensurePacksSeeded(): Promise<void> {
  for (const seed of BUILTIN_PACKS_SEED) {
    try {
      const existing = await db.packDef.findUnique({ where: { slug: seed.slug }, select: { id: true } });
      if (existing) continue;
      await db.packDef.create({
        data: {
          slug: seed.slug,
          product: seed.product,
          name: seed.name,
          description: seed.description,
          priceMonthly: seed.priceMonthly,
          priceInstall: seed.priceInstall,
          modules: JSON.stringify(seed.modules),
          version: 1,
          builtin: true,
        },
      });
    } catch {
      // Le semis ne doit jamais bloquer la lecture des packs.
    }
  }
}

// ── LECTURE ────────────────────────────────────────────────────
export async function listPackDefs(): Promise<PackDefData[]> {
  const rows = await db.packDef.findMany({ orderBy: [{ product: "asc" }, { name: "asc" }] });
  return rows.map(toPackDefData);
}

/** Résout un pack par id, slug, ou ancienne clé codée en dur. */
export async function resolvePackDef(idOrSlugOrLegacyKey: string): Promise<PackDefData | null> {
  if (!idOrSlugOrLegacyKey) return null;
  const byId = await db.packDef.findUnique({ where: { id: idOrSlugOrLegacyKey } });
  if (byId) return toPackDefData(byId);
  const slug = LEGACY_PACK_SLUG[idOrSlugOrLegacyKey] ?? idOrSlugOrLegacyKey;
  const bySlug = await db.packDef.findUnique({ where: { slug } });
  return bySlug ? toPackDefData(bySlug) : null;
}

/** Nombre d'organisations utilisant actuellement chaque pack (trace OrgPack). */
export async function packUsageCounts(): Promise<Record<string, number>> {
  const rows = await db.orgPack.groupBy({ by: ["packId"], _count: { packId: true } });
  const out: Record<string, number> = {};
  for (const r of rows) out[r.packId] = r._count.packId;
  return out;
}

export async function getOrgPackTrace(orgKey: string): Promise<OrgPackTrace | null> {
  const row = await db.orgPack.findUnique({ where: { orgKey } });
  if (!row) return null;
  return {
    packId: row.packId,
    packSlug: row.packSlug,
    packName: row.packName,
    packVersion: row.packVersion,
    packModules: parsePackModules(row.packModules),
    appliedByName: row.appliedByName,
    appliedAt: row.appliedAt,
  };
}

export async function orgsUsingPack(packId: string): Promise<{ orgKey: string }[]> {
  const rows = await db.orgPack.findMany({ where: { packId }, select: { orgKey: true } });
  return rows;
}

// ── LOGIQUE PURE ───────────────────────────────────────────────
/** États cibles d'un pack pour un produit : modules du pack → ON, les autres
 *  → OFF ; les alertes critiques (SOS…) sont toujours ON. */
export function packTargetStates(product: ProductType, packModules: string[]): Record<string, boolean> {
  const target: Record<string, boolean> = {};
  for (const m of productModules(product)) {
    target[m.key] = m.critical ? true : packModules.includes(m.key);
  }
  return target;
}

export type PackApplyDiff = {
  /** Modules qui s'activeront (vert). */
  activates: ModuleDef[];
  /** Modules qui se désactiveront (rouge). */
  deactivates: ModuleDef[];
  /** Modules restés identiques (gris). */
  unchanged: ModuleDef[];
  changes: { key: string; label: string; from: boolean; to: boolean }[];
};

/** Différence entre l'état actuel d'une organisation et la cible du pack. */
export function packApplyDiff(
  product: ProductType,
  currentStates: Record<string, boolean>,
  packModules: string[]
): PackApplyDiff {
  const target = packTargetStates(product, packModules);
  const activates: ModuleDef[] = [];
  const deactivates: ModuleDef[] = [];
  const unchanged: ModuleDef[] = [];
  const changes: { key: string; label: string; from: boolean; to: boolean }[] = [];
  for (const m of productModules(product)) {
    const from = Boolean(currentStates[m.key]);
    const to = Boolean(target[m.key]);
    if (from === to) {
      unchanged.push(m);
    } else {
      (to ? activates : deactivates).push(m);
      changes.push({ key: m.key, label: m.label, from, to });
    }
  }
  return { activates, deactivates, unchanged, changes };
}

/** L'organisation a-t-elle été ajustée module par module après l'application
 *  du pack ? (son état effectif diffère de la cible du pack appliqué) */
export function packIsAdjusted(product: ProductType, states: Record<string, boolean>, packModules: string[]): boolean {
  const target = packTargetStates(product, packModules);
  return productModules(product).some((m) => Boolean(states[m.key]) !== Boolean(target[m.key]));
}

/** Options activées hors pack (ajustements au-delà du contenu du pack). */
export function optionsHorsPack(product: ProductType, states: Record<string, boolean>, packModules: string[]): ModuleDef[] {
  const target = packTargetStates(product, packModules);
  return productModules(product).filter((m) => states[m.key] && !target[m.key]);
}

// ── CRÉATEUR / ÉDITEUR DE PACK (validation) ────────────────────
export type PackSelectionIssue = {
  moduleKey: string;
  moduleLabel: string;
  missing: { key: string; label: string }[];
};

/** Dépendances manquantes dans une sélection de modules pour un produit. */
export function missingRequiresInSelection(
  product: ProductType,
  selected: string[]
): PackSelectionIssue[] {
  const set = new Set(selected);
  const issues: PackSelectionIssue[] = [];
  for (const key of selected) {
    const def = getModuleDef(key);
    if (!def || def.product !== product) continue;
    const missing = (def.requires ?? [])
      .filter((r) => !set.has(r))
      .map((r) => ({ key: r, label: getModuleDef(r)?.label ?? r }));
    if (missing.length > 0) issues.push({ moduleKey: key, moduleLabel: def.label, missing });
  }
  return issues;
}

/**
 * Validation serveur d'un pack à enregistrer :
 *  - toutes les clés existent et appartiennent au produit du pack ;
 *  - les alertes critiques du produit sont forcées (incluses d'office) ;
 *  - aucune dépendance manquante → impossible d'enregistrer un pack incohérent.
 * Retourne la liste corrigée (critiques inclus) ou les erreurs.
 */
export function sanitizePackSelection(
  product: ProductType,
  selected: string[]
): { ok: true; modules: string[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const known = new Set(productModules(product).map((m) => m.key));
  const cleaned = [...new Set(selected)];
  const wrong = cleaned.filter((k) => !known.has(k));
  if (wrong.length > 0) {
    errors.push(
      `Modules hors produit : ${wrong.map((k) => getModuleDef(k)?.label ?? k).join(", ")}. ` +
        "Un pack ne contient que des modules de son produit."
    );
  }
  const forced = productModules(product)
    .filter((m) => m.critical && !cleaned.includes(m.key))
    .map((m) => m.key);
  const modules = [...cleaned.filter((k) => known.has(k)), ...forced];
  const issues = missingRequiresInSelection(product, modules);
  for (const issue of issues) {
    errors.push(
      `« ${issue.moduleLabel} » exige ${issue.missing.map((m) => `« ${m.label} »`).join(", ")}.`
    );
  }
  if (errors.length > 0) return { ok: false, errors };
  // Ordre stable : ordre du catalogue.
  const ordered = productModules(product)
    .filter((m) => modules.includes(m.key))
    .map((m) => m.key);
  return { ok: true, modules: ordered };
}

/** Dépendants directs inclus dans la sélection (pour le décochage en cascade). */
export function dependentModulesInSelection(
  product: ProductType,
  key: string,
  selected: string[]
): ModuleDef[] {
  const set = new Set(selected);
  return productModules(product).filter(
    (m) => m.key !== key && set.has(m.key) && (m.requires ?? []).includes(key)
  );
}

export function slugifyPackName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "pack";
}

/** Slug unique : suffixe -2, -3… si le slug de base est déjà pris. */
export async function uniquePackSlug(name: string): Promise<string> {
  const base = slugifyPackName(name);
  let candidate = base;
  let n = 2;
  while (await db.packDef.findUnique({ where: { slug: candidate }, select: { id: true } })) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}

/** Journal lisible des modifications entre deux versions d'un pack. */
export function packChangelog(
  before: { name: string; description: string; priceMonthly: number; priceInstall: number; modules: string[] },
  after: { name: string; description: string; priceMonthly: number; priceInstall: number; modules: string[] }
): string[] {
  const lines: string[] = [];
  if (before.name !== after.name) lines.push(`nom : « ${before.name} » → « ${after.name} »`);
  if (before.description !== after.description) lines.push("description modifiée");
  if (before.priceMonthly !== after.priceMonthly)
    lines.push(`prix mensuel : ${before.priceMonthly} → ${after.priceMonthly} FCFA`);
  if (before.priceInstall !== after.priceInstall)
    lines.push(`prix d'installation : ${before.priceInstall} → ${after.priceInstall} FCFA`);
  const added = after.modules.filter((k) => !before.modules.includes(k));
  const removed = before.modules.filter((k) => !after.modules.includes(k));
  if (added.length > 0)
    lines.push(`modules ajoutés : ${added.map((k) => getModuleDef(k)?.label ?? k).join(", ")}`);
  if (removed.length > 0)
    lines.push(`modules retirés : ${removed.map((k) => getModuleDef(k)?.label ?? k).join(", ")}`);
  return lines;
}

// ── ORGANISATION SYSTÈME DU CATALOGUE (journal infalsifiable) ──
const CATALOGUE_ORG_ID = "packs-catalogue-system";

async function getOrCreatePackCatalogueOrganisation(): Promise<string | null> {
  try {
    const existing = await db.organisation.findUnique({
      where: { id: CATALOGUE_ORG_ID },
      select: { id: true },
    });
    if (existing) return existing.id;
    await db.organisation.create({
      data: {
        id: CATALOGUE_ORG_ID,
        name: "SmartOne — Catalogue des packs",
        type: "SYSTEM",
        status: "ACTIVE",
        config: JSON.stringify({ catalogue: "packs" }),
      },
      select: { id: true },
    });
    return CATALOGUE_ORG_ID;
  } catch {
    return null;
  }
}

type PackCatalogueAction = "PACK_CREATE" | "PACK_UPDATE" | "PACK_DUPLICATE" | "PACK_ARCHIVE";

/**
 * Journalise une action sur le catalogue de packs :
 *  - une ligne lisible dans ModuleEvent (écran Packs, orgKey « __packs__ ») ;
 *  - une entrée scellée dans le journal infalsifiable `scans` (chaîne de
 *    hash, heure et date serveur) via l'organisation système du catalogue.
 */
export async function journalPackCatalogue(params: {
  action: PackCatalogueAction;
  pack: { id: string; slug: string; name: string; product: ProductType; version: number };
  actor: Actor;
  detail: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  const { action, pack, actor, detail, meta } = params;
  const actionLabel: Record<PackCatalogueAction, string> = {
    PACK_CREATE: "Création du pack",
    PACK_UPDATE: "Modification du pack",
    PACK_DUPLICATE: "Duplication du pack",
    PACK_ARCHIVE: "Archivage du pack",
  };

  // 1) Historique lisible pour l'écran Packs.
  try {
    await db.moduleEvent.create({
      data: {
        orgKey: "__packs__",
        orgName: "Catalogue des packs",
        product: pack.product,
        moduleKey: `pack:${pack.slug}`,
        moduleLabel: pack.name,
        action,
        prevState: null,
        newState: true,
        actorUserId: actor.userId,
        actorName: actor.name,
        meta: JSON.stringify({
          ...(meta ?? {}),
          packSlug: pack.slug,
          packVersion: pack.version,
          detail,
        }),
      },
    });
  } catch {
    // L'historique lisible ne doit jamais bloquer l'action.
  }

  // 2) Journal infalsifiable (chaîne de hash, horodatage serveur).
  try {
    const organisationId = await getOrCreatePackCatalogueOrganisation();
    if (!organisationId) return;
    await appendScan({
      organisationId,
      direction: "EVENT",
      sujetType: "PACK",
      sujetId: pack.slug,
      personName: pack.name,
      scannerUserId: actor.userId,
      scannerName: actor.name,
      method: "MANUEL",
      result: "ACCEPTED",
      reason: `${actionLabel[action]} « ${pack.name} » (v${pack.version}) — ${detail}`,
      deviceMeta: JSON.stringify({ produit: pack.product, packId: pack.id }),
    });
  } catch {
    // Best effort : une erreur de journal ne casse jamais l'action SuperAdmin.
  }
}
