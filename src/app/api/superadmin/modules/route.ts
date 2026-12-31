// ─────────────────────────────────────────────────────────────
// API SUPERADMIN — MODULES ACTIVABLES PAR ORGANISATION
// Seul le rôle SUPERADMIN peut lire ou changer l'état des modules.
//   GET  ?orgs=1                    → liste des organisations pilotables
//   GET  ?org=<orgKey>              → état détaillé + historique d'une org
//   POST { orgKey, action, ... }    → toggle | pack (avec journalisation)
// Les packs proposés viennent de la base (packs personnalisés du créateur,
// anciens packs codés en dur semés) — voir /api/superadmin/packs.
// ─────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from "next/server";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { db } from "@/lib/db";
import {
  applyModuleChange,
  getOrgModulesForAdmin,
  getOrgPackStatusForAdmin,
  listModuleOrganisations,
} from "@/core/modules";
import { parseOrgKey, PRODUCT_LABELS } from "@/core/modules-catalog";
import { ensurePacksSeeded, listPackDefs } from "@/core/packs";

export async function GET(request: NextRequest) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (!user) return error;

  const org = request.nextUrl.searchParams.get("org");
  const wantOrgs = request.nextUrl.searchParams.get("orgs");

  if (wantOrgs) {
    await ensurePacksSeeded();
    const [orgs, packs, traces] = await Promise.all([
      listModuleOrganisations(),
      listPackDefs(),
      db.orgPack.findMany({
        select: { orgKey: true, packName: true, packSlug: true, packVersion: true },
      }),
    ]);
    const packByOrg = new Map(traces.map((t) => [t.orgKey, t]));
    return jsonOk({
      orgs: orgs.map((o) => ({
        ...o,
        orgPack: packByOrg.get(o.orgKey)
          ? {
              packName: packByOrg.get(o.orgKey)!.packName,
              packSlug: packByOrg.get(o.orgKey)!.packSlug,
              packVersion: packByOrg.get(o.orgKey)!.packVersion,
            }
          : null,
      })),
      packs,
      productLabels: PRODUCT_LABELS,
    });
  }

  if (org) {
    const parsed = parseOrgKey(org);
    if (!parsed) return jsonError("Organisation inconnue", 400);
    let product: "CITE" | "SCHOOL" | "BUSINESS";
    if (parsed.kind === "residence") {
      product = "CITE";
    } else {
      const row = await db.organisation.findUnique({
        where: { id: parsed.id },
        select: { type: true },
      });
      if (!row || (row.type !== "SCHOOL" && row.type !== "BUSINESS")) {
        return jsonError("Organisation introuvable", 404);
      }
      product = row.type as "SCHOOL" | "BUSINESS";
    }
    await ensurePacksSeeded();
    const [data, packs, currentPack] = await Promise.all([
      getOrgModulesForAdmin(org, product),
      listPackDefs(),
      getOrgPackStatusForAdmin(org, product),
    ]);
    return jsonOk({
      orgKey: org,
      product,
      productLabel: PRODUCT_LABELS[product],
      modules: data.modules,
      states: data.states,
      history: data.history,
      packs: packs.filter((p) => p.product === product && !p.archived),
      currentPack,
    });
  }

  return jsonError("Paramètre manquant : org ou orgs", 400);
}

export async function POST(request: NextRequest) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (!user) return error;

  let body: {
    orgKey?: string;
    action?: "toggle" | "pack";
    moduleKey?: string;
    enabled?: boolean;
    packKey?: string;
    packId?: string;
    confirm?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide", 400);
  }
  if (!body.orgKey || !body.action) {
    return jsonError("Paramètres manquants : orgKey et action", 400);
  }

  const result = await applyModuleChange({
    orgKey: body.orgKey,
    actor: { userId: user.id, name: user.name },
    action: body.action,
    moduleKey: body.moduleKey,
    enabled: body.enabled,
    packKey: body.packKey,
    packId: body.packId,
    confirm: body.confirm === true,
  });

  if (!result.ok) {
    return NextResponse.json(result, { status: result.status });
  }
  return jsonOk(result);
}
