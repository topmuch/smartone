// ─────────────────────────────────────────────────────────────
// MODULES ACTIVABLES — moteur serveur (DB, gardes, journal infalsifiable).
// Le catalogue (données pures) vit dans modules-catalog.ts.
//
// Trois usages :
//   1. Menus : getOrgModuleStates() → filtrage serveur des navs (stables).
//   2. Pages : isModuleActive() → écran propre « Module non activé pour votre
//      organisation », y compris par URL directe.
//   3. APIs  : requireModule() → 403 JSON avec le même message propre.
//
// Journalisation : chaque activation / désactivation / application de pack est
// écrite DEUX fois — table ModuleEvent (historique lisible) ET journal
// infalsifiable `scans` (chaîne de hash SHA-256, date et heure serveur).
// ─────────────────────────────────────────────────────────────
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { appendScan } from "@/core/scan-journal";
import { getOrCreateCiteOrganisation } from "@/lib/cite-journal";
import {
  ALL_MODULES,
  getModuleDef,
  getPack,
  impactedByDisable,
  mergeModuleStates,
  missingForEnable,
  packChanges,
  residenceOrgKey,
  organisationOrgKey,
  MODULE_OFF_MESSAGE,
  type ModuleDef,
  type ProductType,
} from "@/core/modules-catalog";

export type ModuleStateRow = { moduleKey: string; enabled: boolean };

/** États de tous les modules d'une organisation (défauts du catalogue + lignes DB). */
export async function getOrgModuleStates(orgKey: string, product: ProductType): Promise<Record<string, boolean>> {
  const rows = await db.orgModule.findMany({
    where: { orgKey },
    select: { moduleKey: true, enabled: true },
  });
  return mergeModuleStates(product, rows);
}

/** Un module précis est-il actif pour cette organisation ? */
export async function isModuleActive(orgKey: string, moduleKey: string): Promise<boolean> {
  const def = getModuleDef(moduleKey);
  if (!def) return true; // module inconnu du catalogue → ne rien bloquer
  if (def.critical) return true; // alerte critique : toujours active
  const row = await db.orgModule.findUnique({
    where: { orgKey_moduleKey: { orgKey, moduleKey } },
    select: { enabled: true },
  });
  if (!row) return def.defaultActive;
  return Boolean(row?.enabled) || Boolean(def.critical);
}

/** Réponse 403 propre pour les APIs quand un module est désactivé. */
export function moduleOffResponse(): NextResponse {
  return NextResponse.json({ error: MODULE_OFF_MESSAGE, code: "MODULE_DESACTIVE" }, { status: 403 });
}

/** Garde API : null si le module est actif, sinon la réponse 403 à renvoyer. */
export async function requireModule(orgKey: string, moduleKey: string): Promise<NextResponse | null> {
  const active = await isModuleActive(orgKey, moduleKey);
  return active ? null : moduleOffResponse();
}

/** Résidence principale d'un résident (membre principal, sinon première). */
export async function residentPrimaryResidenceId(userId: string): Promise<string | null> {
  const memberships = await db.logementMember.findMany({
    where: { userId },
    include: { logement: { select: { residenceId: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    take: 1,
  });
  return memberships[0]?.logement.residenceId ?? null;
}

/** Garde API côté résident cité : dépend de la résidence principale du user. */
export async function requireResidentModule(userId: string, moduleKey: string): Promise<NextResponse | null> {
  const residenceId = await residentPrimaryResidenceId(userId);
  if (!residenceId) return null; // sans résidence, les gardes de rôle s'appliquent déjà
  return requireModule(residenceOrgKey(residenceId), moduleKey);
}

/** Garde API côté syndic / guérite cité. */
export async function requireResidenceModule(residenceId: string | null | undefined, moduleKey: string): Promise<NextResponse | null> {
  if (!residenceId) return null;
  return requireModule(residenceOrgKey(residenceId), moduleKey);
}

// ── JOURNALISATION (infalsifiable + historique lisible) ────────

type Actor = { userId: string; name: string };

type ModuleChange = { key: string; from: boolean; to: boolean };

/**
 * Journalise chaque changement de module :
 *  - une entrée chaînée (hash SHA-256 + heure serveur) dans le journal
 *    infalsifiable `scans` de l'organisation (ombre CITE pour une résidence) ;
 *  - une ligne lisible dans ModuleEvent pour l'écran SuperAdmin.
 */
export async function journalModuleChanges(params: {
  orgKey: string;
  orgName: string;
  product: ProductType;
  actor: Actor;
  action: "TOGGLE" | "PACK";
  changes: ModuleChange[];
  packLabel?: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  const { orgKey, orgName, product, actor, action, changes, packLabel, meta } = params;
  if (changes.length === 0) return;

  // 1) Historique lisible pour l'écran Modules.
  try {
    await db.moduleEvent.createMany({
      data: changes.map((c) => ({
        orgKey,
        orgName,
        product,
        moduleKey: c.key,
        moduleLabel: getModuleDef(c.key)?.label ?? c.key,
        action,
        prevState: c.from,
        newState: c.to,
        actorUserId: actor.userId,
        actorName: actor.name,
        meta: JSON.stringify({
          ...(meta ?? {}),
          ...(packLabel ? { pack: packLabel } : {}),
        }),
      })),
    });
  } catch {
    // L'historique lisible ne doit jamais bloquer le changement lui-même.
  }

  // 2) Journal infalsifiable (chaîne de hash, horodatage serveur).
  try {
    let organisationId: string | null = null;
    if (orgKey.startsWith("residence:")) {
      const residenceId = orgKey.slice("residence:".length);
      organisationId = await getOrCreateCiteOrganisation(residenceId, orgName);
    } else {
      const found = await db.organisation.findUnique({
        where: { id: orgKey.slice("organisation:".length) },
        select: { id: true },
      });
      organisationId = found?.id ?? null;
    }
    if (!organisationId) return;

    for (const c of changes) {
      const def = getModuleDef(c.key);
      await appendScan({
        organisationId,
        direction: "EVENT",
        sujetType: "MODULE",
        sujetId: c.key,
        personName: def?.label ?? c.key,
        scannerUserId: actor.userId,
        scannerName: actor.name,
        method: "MANUEL",
        result: "ACCEPTED",
        reason:
          `${action === "PACK" ? `Pack « ${packLabel} »` : "Changement manuel"} — ` +
          `module « ${def?.label ?? c.key} » : ${c.from ? "activé" : "désactivé"} → ${c.to ? "activé" : "désactivé"}`,
        deviceMeta: JSON.stringify({ produit: product, orgKey }),
      });
    }
  } catch {
    // Best effort : une erreur de journal ne casse jamais l'action SuperAdmin.
  }
}

// ── LISTE DES ORGANISATIONS (écran SuperAdmin) ─────────────────

export type ModulesOrg = {
  orgKey: string;
  name: string;
  product: ProductType;
  neighborhood: string | null;
  status: string;
};

/** Toutes les organisations pilotables : résidences (Cité), écoles, boutiques. */
export async function listModuleOrganisations(): Promise<ModulesOrg[]> {
  const [residences, orgs] = await Promise.all([
    db.residence.findMany({ select: { id: true, name: true, neighborhood: true, status: true }, orderBy: { name: "asc" } }),
    db.organisation.findMany({
      where: { type: { in: ["SCHOOL", "BUSINESS"] } },
      select: { id: true, name: true, type: true, neighborhood: true, status: true },
      orderBy: { name: "asc" },
    }),
  ]);
  return [
    ...residences.map((r) => ({
      orgKey: residenceOrgKey(r.id),
      name: r.name,
      product: "CITE" as ProductType,
      neighborhood: r.neighborhood,
      status: r.status,
    })),
    ...orgs.map((o) => ({
      orgKey: `organisation:${o.id}`,
      name: o.name,
      product: o.type as ProductType,
      neighborhood: o.neighborhood,
      status: o.status,
    })),
  ];
}

// ── APPLICATION DES CHANGEMENTS (toggle / pack) ────────────────

export type ModuleChangeResult = {
  ok: boolean;
  status: number;
  message?: string;
  code?: string;
  impacted?: { key: string; label: string }[];
  missing?: { key: string; label: string }[];
  states?: Record<string, boolean>;
  changes?: { key: string; label: string; from: boolean; to: boolean }[];
};

/** Applique un toggle ou un pack avec validation des dépendances + journalisation. */
export async function applyModuleChange(params: {
  orgKey: string;
  actor: Actor;
  action: "toggle" | "pack";
  moduleKey?: string;
  enabled?: boolean;
  packKey?: string;
  confirm?: boolean; // confirmation explicite pour les désactivations à impact
}): Promise<ModuleChangeResult> {
  const { orgKey, actor, action, confirm } = params;
  const parsed = orgKey.startsWith("residence:")
    ? { kind: "residence" as const }
    : orgKey.startsWith("organisation:")
      ? { kind: "organisation" as const }
      : null;
  if (!parsed) return { ok: false, status: 400, message: "Organisation inconnue" };

  // Résoudre l'organisation (nom + produit).
  let orgName: string;
  let product: ProductType;
  if (parsed.kind === "residence") {
    const residence = await db.residence.findUnique({
      where: { id: orgKey.slice("residence:".length) },
      select: { id: true, name: true },
    });
    if (!residence) return { ok: false, status: 404, message: "Résidence introuvable" };
    orgName = residence.name;
    product = "CITE";
  } else {
    const org = await db.organisation.findUnique({
      where: { id: orgKey.slice("organisation:".length) },
      select: { id: true, name: true, type: true },
    });
    if (!org || (org.type !== "SCHOOL" && org.type !== "BUSINESS")) {
      return { ok: false, status: 404, message: "Organisation introuvable" };
    }
    orgName = org.name;
    product = org.type as ProductType;
  }

  const states = await getOrgModuleStates(orgKey, product);

  // ── Toggle unitaire ──
  if (action === "toggle") {
    const def = getModuleDef(params.moduleKey ?? "");
    if (!def || def.product !== product) {
      return { ok: false, status: 400, message: "Module inconnu pour ce produit" };
    }
    if (def.critical && params.enabled === false) {
      return {
        ok: false,
        status: 409,
        code: "MODULE_CRITIQUE",
        message: `« ${def.label} » est une alerte critique de sécurité : elle ne peut pas être désactivée.`,
      };
    }
    const target = !states[def.key];
    if (target === true) {
      const missing = missingForEnable(product, def.key, states);
      if (missing.length > 0) {
        return {
          ok: false,
          status: 409,
          code: "DEPENDANCE_MANQUANTE",
          message:
            `Impossible d'activer « ${def.label} » : activez d'abord ` +
            missing.map((m) => `« ${m.label} »`).join(", ") + ".",
          missing,
        };
      }
    } else {
      const impacted = impactedByDisable(product, def.key, states);
      if (impacted.length > 0 && !confirm) {
        return {
          ok: false,
          status: 409,
          code: "CONFIRMATION_REQUISE",
          message:
            `« ${def.label} » est requis par : ${impacted.map((m) => `« ${m.label} »`).join(", ")}. ` +
            "Confirmez pour désactiver l'ensemble.",
          impacted: impacted.map((m) => ({ key: m.key, label: m.label })),
        };
      }
    }
    // Désactivation avec confirmation → CASCADE : les modules dépendants actifs
    // (transitivement) sont désactivés avec lui. Leurs données sont conservées.
    const toChange: { key: string; from: boolean; to: boolean }[] = [
      { key: def.key, from: Boolean(states[def.key]), to: target },
    ];
    if (target === false) {
      const cascade = new Set<string>([def.key]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const m of ALL_MODULES) {
          if (m.product !== product || m.critical || cascade.has(m.key)) continue;
          if (!states[m.key]) continue;
          if (m.requires?.some((r) => cascade.has(r))) {
            cascade.add(m.key);
            grew = true;
          }
        }
      }
      cascade.delete(def.key);
      for (const k of cascade) {
        toChange.push({ key: k, from: Boolean(states[k]), to: false });
      }
    }
    for (const c of toChange) {
      await db.orgModule.upsert({
        where: { orgKey_moduleKey: { orgKey, moduleKey: c.key } },
        create: { orgKey, moduleKey: c.key, enabled: c.to, updatedBy: actor.userId },
        update: { enabled: c.to, updatedBy: actor.userId },
      });
    }
    await journalModuleChanges({
      orgKey,
      orgName,
      product,
      actor,
      action: "TOGGLE",
      changes: toChange,
      meta: meta_issuedBy(actor),
    });
    const newStates = await getOrgModuleStates(orgKey, product);
    const labels = toChange.map((c) => `« ${getModuleDef(c.key)?.label ?? c.key} »`);
    return {
      ok: true,
      status: 200,
      message:
        target
          ? `« ${def.label} » activé.`
          : `${labels.join(", ")} désactivé${labels.length > 1 ? "s" : ""} — les données sont conservées.`,
      states: newStates,
      changes: toChange.map((c) => ({ key: c.key, label: getModuleDef(c.key)?.label ?? c.key, from: c.from, to: c.to })),
    };
  }

  // ── Pack prédéfini ──
  const pack = getPack(params.packKey ?? "");
  if (!pack) return { ok: false, status: 400, message: "Pack inconnu" };
  if (pack.product !== product) {
    return { ok: false, status: 400, message: "Ce pack ne s'applique pas à ce type d'organisation" };
  }
  const changes = packChanges(pack, states);
  if (changes.length === 0) {
    return { ok: true, status: 200, message: "Le pack est déjà appliqué — aucun changement.", states };
  }
  // Les désactivations du pack qui cassent des dépendances internes ne peuvent
  // pas se produire (les packs sont cohérents), mais on vérifie quand même :
  const simulated = { ...states };
  for (const c of changes) simulated[c.key] = c.to;
  const incoherences: string[] = [];
  for (const m of ALL_MODULES) {
    if (m.product !== product || !m.requires?.length || m.critical) continue;
    if (!simulated[m.key]) continue;
    const missing = m.requires.filter((r) => !simulated[r]);
    if (missing.length > 0) {
      incoherences.push(
        `« ${m.label} » exige ${missing.map((r) => `« ${getModuleDef(r)?.label ?? r} »`).join(", ")}.`
      );
    }
  }
  if (incoherences.length > 0) {
    return {
      ok: false,
      status: 409,
      code: "PACK_INCOHERENT",
      message: "Combinaison impossible : " + incoherences.join(" ") + " Corrigez module par module d'abord.",
    };
  }
  // Confirmation obligatoire si le pack désactive des modules actuellement actifs.
  const disables = changes.filter((c) => c.from && !c.to);
  if (disables.length > 0 && !confirm) {
    return {
      ok: false,
      status: 409,
      code: "CONFIRMATION_REQUISE",
      message:
        `Ce pack va désactiver : ${disables.map((c) => `« ${c.label} »`).join(", ")}. ` +
        "Confirmez pour appliquer — les données sont conservées.",
      impacted: disables.map((c) => ({ key: c.key, label: c.label })),
    };
  }
  for (const c of changes) {
    await db.orgModule.upsert({
      where: { orgKey_moduleKey: { orgKey, moduleKey: c.key } },
      create: { orgKey, moduleKey: c.key, enabled: c.to, updatedBy: actor.userId },
      update: { enabled: c.to, updatedBy: actor.userId },
    });
  }
  await journalModuleChanges({
    orgKey,
    orgName,
    product,
    actor,
    action: "PACK",
    changes: changes.map((c) => ({ key: c.key, from: c.from, to: c.to })),
    packLabel: pack.label,
    meta: meta_issuedBy(actor),
  });
  const newStates = await getOrgModuleStates(orgKey, product);
  return {
    ok: true,
    status: 200,
    message: `Pack « ${pack.label} » appliqué (${changes.length} changement${changes.length > 1 ? "s" : ""}).`,
    states: newStates,
    changes,
  };
}

function meta_issuedBy(actor: Actor): Record<string, unknown> {
  return { par: actor.name };
}

// ── LECTURE POUR L'ÉCRAN SUPERADMIN ────────────────────────────

export type ModuleUiRow = ModuleDef & {
  enabled: boolean;
  /** Modules impactés si on désactive celui-ci (dépendants actifs). */
  impactedCount: number;
};

export async function getOrgModulesForAdmin(orgKey: string, product: ProductType) {
  const states = await getOrgModuleStates(orgKey, product);
  const modules: ModuleUiRow[] = [];
  for (const def of ALL_MODULES) {
    if (def.product !== product) continue;
    const impacted = impactedByDisable(product, def.key, states);
    modules.push({ ...def, enabled: Boolean(states[def.key]), impactedCount: impacted.length });
  }
  const history = await db.moduleEvent.findMany({
    where: { orgKey },
    orderBy: { serverTime: "desc" },
    take: 20,
  });
  return { states, modules, history };
}

// ── GARDES D'ÉCRAN (pages serveur) ─────────────────────────────
import { ModuleDesactive } from "@/components/smartone/ModuleDesactive";

// Ré-exports pratiques : les routes API importent les clés d'organisation
// directement depuis "@/core/modules".
export { residenceOrgKey, organisationOrgKey } from "@/core/modules-catalog";

/**
 * Garde d'écran résident cité : rend l'écran propre « Module non activé pour
 * votre organisation » (y compris par URL directe), ou null si autorisé.
 */
export async function guardResidentModulePage(
  userId: string,
  moduleKey: string,
  moduleLabel?: string
): Promise<React.ReactNode> {
  const residenceId = await residentPrimaryResidenceId(userId);
  if (!residenceId) return null;
  if (await isModuleActive(residenceOrgKey(residenceId), moduleKey)) return null;
  return <ModuleDesactive moduleLabel={moduleLabel} />;
}

/** Garde d'écran syndic / guérite cité (résidence du compte). */
export async function guardResidenceModulePage(
  residenceId: string | null | undefined,
  moduleKey: string,
  moduleLabel?: string,
  backHref = "/manager"
): Promise<React.ReactNode> {
  if (!residenceId) return null;
  if (await isModuleActive(residenceOrgKey(residenceId), moduleKey)) return null;
  return <ModuleDesactive moduleLabel={moduleLabel} backHref={backHref} backLabel="Retour" />;
}

/**
 * Garde d'écran organisation School / Business : résout la première organisation
 * active du type demandé pour l'utilisateur, puis vérifie le module.
 */
export async function guardOrgModulePage(
  userId: string,
  orgType: "SCHOOL" | "BUSINESS",
  moduleKey: string,
  moduleLabel?: string
): Promise<React.ReactNode> {
  const membership = await db.membreOrganisation.findFirst({
    where: { userId, status: "ACTIVE", organisation: { type: orgType, status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (!membership) return null;
  if (await isModuleActive(organisationOrgKey(membership.organisation.id), moduleKey)) return null;
  return (
    <ModuleDesactive
      moduleLabel={moduleLabel}
      backHref={orgType === "BUSINESS" ? "/business" : "/school"}
      backLabel="Retour au tableau de bord"
    />
  );
}
