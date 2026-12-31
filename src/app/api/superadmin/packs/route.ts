// ─────────────────────────────────────────────────────────────
// API SUPERADMIN — CRÉATEUR DE PACKS PERSONNALISÉS
// Seul le rôle SUPERADMIN accède aux packs.
//   GET                          → packs, usages, organisations + pack courant,
//                                  revenu récurrent théorique, journal catalogue
//   POST { action, ... }         → create | update | duplicate | archive | reapply
//
// RÈGLE CRITIQUE : modifier un pack ne change JAMAIS les organisations qui
// l'utilisent déjà. Répercuter une modification exige l'action explicite
// « reapply », qui renvoie d'abord l'aperçu par organisation (confirm=false)
// puis n'applique qu'après confirmation (confirm=true).
// Chaque action est journalisée (ModuleEvent + journal infalsifiable `scans`).
// ─────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { db } from "@/lib/db";
import { getOrgModuleStates, getOrgPackStatusForAdmin, listModuleOrganisations, reapplyPackDef } from "@/core/modules";
import {
  ensurePacksSeeded,
  journalPackCatalogue,
  listPackDefs,
  packChangelog,
  packUsageCounts,
  parsePackModules,
  resolvePackDef,
  sanitizePackSelection,
  uniquePackSlug,
} from "@/core/packs";
import { PRODUCT_LABELS, type ProductType } from "@/core/modules-catalog";

type PackInput = {
  product?: string;
  name?: string;
  description?: string;
  priceMonthly?: number;
  priceInstall?: number;
  modules?: string[];
};

function jsonErrorWithCode(message: string, status: number, code: string) {
  return NextResponse.json({ error: message, code }, { status });
}

/** Réponse pack normalisée : modules toujours en tableau (pas de JSON brut). */
function packResponse(row: { modules: string } & Record<string, unknown>) {
  return { ...row, modules: parsePackModules(row.modules) };
}

export async function GET() {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (!user) return error;

  await ensurePacksSeeded();
  const [packs, usage, orgs] = await Promise.all([
    listPackDefs(),
    packUsageCounts(),
    listModuleOrganisations(),
  ]);

  // Pack courant + ajustements + prix, organisation par organisation.
  const orgRows = [];
  let revenueTotal = 0;
  for (const org of orgs) {
    const trace = await db.orgPack.findUnique({ where: { orgKey: org.orgKey } });
    let packSlug: string | null = null;
    let appliedAt: string | null = null;
    let adjusted = false;
    let optionsHorsPack: { key: string; label: string }[] = [];
    let monthlyPrice = 0;
    if (trace) {
      const status = await getOrgPackStatusForAdmin(org.orgKey, org.product);
      packSlug = trace.packSlug;
      appliedAt = trace.appliedAt.toISOString();
      adjusted = status?.adjusted ?? false;
      optionsHorsPack = status?.optionsHorsPack ?? [];
      const packRow = await db.packDef.findUnique({
        where: { id: trace.packId },
        select: { priceMonthly: true },
      });
      monthlyPrice = packRow?.priceMonthly ?? 0;
    }
    if (org.status === "ACTIVE") revenueTotal += monthlyPrice;
    orgRows.push({
      orgKey: org.orgKey,
      name: org.name,
      product: org.product,
      neighborhood: org.neighborhood,
      status: org.status,
      pack: trace
        ? {
            packId: trace.packId,
            packSlug,
            packName: trace.packName,
            packVersion: trace.packVersion,
            appliedAt,
            appliedByName: trace.appliedByName,
            adjusted,
            optionsHorsPack,
            priceMonthly: monthlyPrice,
          }
        : null,
    });
  }

  // Journal du catalogue (créations, modifications, duplications, archivages).
  const events = await db.moduleEvent.findMany({
    where: { orgKey: "__packs__" },
    orderBy: { serverTime: "desc" },
    take: 20,
  });

  return jsonOk({
    packs,
    usage,
    orgs: orgRows,
    revenueTotal,
    productLabels: PRODUCT_LABELS,
    events,
  });
}

export async function POST(request: NextRequest) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (!user) return error;
  const actor = { userId: user.id, name: user.name };

  let body: {
    action?: "create" | "update" | "duplicate" | "archive" | "reapply";
    id?: string;
    packId?: string;
    archived?: boolean;
    confirm?: boolean;
    name?: string;
    pack?: PackInput;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide", 400);
  }
  if (!body.action) return jsonError("Paramètre manquant : action", 400);

  // ── Création ──
  if (body.action === "create") {
    const input = body.pack ?? {};
    const name = (input.name ?? "").trim();
    if (!name) return jsonError("Le nom du pack est obligatoire", 400);
    const product = input.product as ProductType;
    if (!PRODUCT_LABELS[product]) return jsonError("Produit inconnu", 400);
    const sanitized = sanitizePackSelection(product, input.modules ?? []);
    if (!sanitized.ok) return jsonErrorWithCode(sanitized.errors.join(" "), 400, "PACK_INCOHERENT");
    const priceMonthly = Math.max(0, Math.round(Number(input.priceMonthly) || 0));
    const priceInstall = Math.max(0, Math.round(Number(input.priceInstall) || 0));
    const slug = await uniquePackSlug(name);
    const pack = await db.packDef.create({
      data: {
        slug,
        product,
        name,
        description: (input.description ?? "").trim(),
        priceMonthly,
        priceInstall,
        modules: JSON.stringify(sanitized.modules),
        version: 1,
        builtin: false,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
    });
    await journalPackCatalogue({
      action: "PACK_CREATE",
      pack: { id: pack.id, slug: pack.slug, name: pack.name, product, version: 1 },
      actor,
      detail: `${sanitized.modules.length} modules inclus`,
      meta: { modules: sanitized.modules },
    });
    return jsonOk({ pack: packResponse(pack), message: `Pack « ${name} » créé.` });
  }

  // ── Modification ──
  if (body.action === "update") {
    if (!body.id) return jsonError("Paramètre manquant : id", 400);
    const before = await resolvePackDef(body.id);
    if (!before) return jsonError("Pack introuvable", 404);
    const input = body.pack ?? {};
    const name = (input.name ?? before.name).trim();
    if (!name) return jsonError("Le nom du pack est obligatoire", 400);
    // Le produit d'un pack est immuable (sinon ses modules changeraient de produit).
    const sanitized = sanitizePackSelection(before.product, input.modules ?? before.modules);
    if (!sanitized.ok) return jsonErrorWithCode(sanitized.errors.join(" "), 400, "PACK_INCOHERENT");
    const priceMonthly = Math.max(0, Math.round(Number(input.priceMonthly ?? before.priceMonthly)));
    const priceInstall = Math.max(0, Math.round(Number(input.priceInstall ?? before.priceInstall)));
    const version = before.version + 1;
    const pack = await db.packDef.update({
      where: { id: before.id },
      data: {
        name,
        description: (input.description ?? before.description).trim(),
        priceMonthly,
        priceInstall,
        modules: JSON.stringify(sanitized.modules),
        version,
        updatedBy: actor.userId,
      },
    });
    // RÈGLE CRITIQUE : aucun changement ici pour les organisations utilisant
    // déjà le pack — elles conservent leur configuration et leur instantané.
    const changes = packChangelog(
      {
        name: before.name,
        description: before.description,
        priceMonthly: before.priceMonthly,
        priceInstall: before.priceInstall,
        modules: before.modules,
      },
      { name, description: pack.description, priceMonthly, priceInstall, modules: sanitized.modules }
    );
    await journalPackCatalogue({
      action: "PACK_UPDATE",
      pack: { id: pack.id, slug: pack.slug, name: pack.name, product: before.product, version },
      actor,
      detail: changes.length > 0 ? changes.join(" ; ") : "aucun changement de contenu",
      meta: { modules: sanitized.modules, organisationsNonAffectees: true },
    });
    return jsonOk({
      pack: packResponse(pack),
      message:
        `Pack « ${name} » enregistré (v${version}). Les organisations qui l'utilisent déjà ne sont ` +
        "pas modifiées — utilisez « Réappliquer aux organisations » pour répercuter les changements.",
    });
  }

  // ── Duplication ──
  if (body.action === "duplicate") {
    if (!body.id) return jsonError("Paramètre manquant : id", 400);
    const source = await resolvePackDef(body.id);
    if (!source) return jsonError("Pack introuvable", 404);
    const input = body.pack ?? {};
    const name = (body.name ?? input.name ?? `${source.name} (copie)`).trim() || `${source.name} (copie)`;
    const sanitized = sanitizePackSelection(
      source.product,
      input.modules ?? source.modules
    );
    if (!sanitized.ok) return jsonErrorWithCode(sanitized.errors.join(" "), 400, "PACK_INCOHERENT");
    const slug = await uniquePackSlug(name);
    const pack = await db.packDef.create({
      data: {
        slug,
        product: source.product,
        name,
        description: (input.description ?? source.description).trim(),
        priceMonthly: Math.max(0, Math.round(Number(input.priceMonthly ?? source.priceMonthly))),
        priceInstall: Math.max(0, Math.round(Number(input.priceInstall ?? source.priceInstall))),
        modules: JSON.stringify(sanitized.modules),
        version: 1,
        builtin: false,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
    });
    await journalPackCatalogue({
      action: "PACK_DUPLICATE",
      pack: { id: pack.id, slug: pack.slug, name: pack.name, product: source.product, version: 1 },
      actor,
      detail: `copie de « ${source.name} » (v${source.version})`,
      meta: { sourcePackId: source.id, sourcePackSlug: source.slug, modules: sanitized.modules },
    });
    return jsonOk({ pack: packResponse(pack), message: `Pack « ${source.name} » dupliqué en « ${name} ».` });
  }

  // ── Archivage / désarchivage ──
  if (body.action === "archive") {
    if (!body.id) return jsonError("Paramètre manquant : id", 400);
    const packRow = await resolvePackDef(body.id);
    if (!packRow) return jsonError("Pack introuvable", 404);
    const archived = body.archived !== false;
    const pack = await db.packDef.update({
      where: { id: packRow.id },
      data: { archived, updatedBy: actor.userId },
    });
    await journalPackCatalogue({
      action: "PACK_ARCHIVE",
      pack: { id: pack.id, slug: pack.slug, name: pack.name, product: packRow.product, version: pack.version },
      actor,
      detail: archived
        ? "archivé — disparaît des choix d'application ; les organisations qui l'utilisent gardent leur configuration"
        : "désarchivé — de nouveau proposé à l'application",
      meta: { archived },
    });
    return jsonOk({
      pack: packResponse(pack),
      message: archived
        ? `Pack « ${pack.name} » archivé — plus proposé à l'application, historique conservé.`
        : `Pack « ${pack.name} » désarchivé.`,
    });
  }

  // ── Réappliquer aux organisations (aperçu puis confirmation) ──
  if (body.action === "reapply") {
    const packId = body.packId ?? body.id;
    if (!packId) return jsonError("Paramètre manquant : packId", 400);
    const result = await reapplyPackDef({ packId, actor, confirm: body.confirm === true });
    if (!result.ok) {
      return NextResponse.json(result, { status: result.status });
    }
    return jsonOk(result);
  }

  return jsonError("Action inconnue", 400);
}
