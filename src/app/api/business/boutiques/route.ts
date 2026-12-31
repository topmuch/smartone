// ─────────────────────────────────────────────────────────────
// Smart Business — Boutiques (unités type BOUTIQUE)
// GET    : boutiques + statut du jour + employés présents + horaire
// POST   : création d'une boutique (QR mur BQE-XXXX)  — PATRON|MANAGER
// PATCH  : édition (nom, GPS, rayon, horaires, active) — PATRON
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseBoutiqueDetails } from "@/core/geofence";
import { requireModule, organisationOrgKey } from "@/core/modules";
import {
  jourIso,
  jourSemaineIso,
  normalizeHoraireParJour,
  normalizeJoursFermes,
  presencesDuJour,
} from "@/core/business";

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function randomChars(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  }
  return out;
}

function orgIdFrom(request: Request): string | null {
  return new URL(request.url).searchParams.get("orgId");
}

/** GET ?orgId — boutiques de l'organisation avec leur état du jour. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const [boutiques, presences] = await Promise.all([
    db.unite.findMany({
      where: { organisationId: orgId, type: "BOUTIQUE" },
      orderBy: { createdAt: "asc" },
    }),
    presencesDuJour(orgId),
  ]);

  const jour = jourIso();
  const statuts = await db.statutBoutiqueJour.findMany({ where: { uniteId: { in: boutiques.map((b) => b.id) }, date: jour } });
  const openedByUserIds = [...new Set(statuts.map((s) => s.openedByUserId).filter((v): v is string => Boolean(v)))];
  const openers = openedByUserIds.length
    ? await db.user.findMany({ where: { id: { in: openedByUserIds } }, select: { id: true, name: true } })
    : [];
  const openersById = new Map(openers.map((u) => [u.id, u.name]));

  const js = String(jourSemaineIso());

  const rows = boutiques.map((b) => {
    const details = parseBoutiqueDetails(b.details);
    const statut = statuts.find((s) => s.uniteId === b.id) ?? null;
    return {
      id: b.id,
      name: b.name,
      code: b.code,
      active: b.active,
      lat: details.lat,
      lng: details.lng,
      rayonM: details.rayonM,
      horaireParJour: details.horaireParJour,
      joursFermes: details.joursFermes,
      horaireDuJour: details.joursFermes.includes(Number(js)) ? null : (details.horaireParJour[js] ?? null),
      statutJour: statut
        ? {
            statut: statut.statut,
            openedAt: statut.openedAt?.toISOString() ?? null,
            openedByName: statut.openedByUserId ? (openersById.get(statut.openedByUserId) ?? null) : null,
            closedAt: statut.closedAt?.toISOString() ?? null,
            alerteOuverture: statut.alerteOuverture,
            alerteAbsence: statut.alerteAbsence,
          }
        : null,
      employesPresents: presences.filter((p) => p.present && p.uniteId === b.id).map((p) => p.name),
    };
  });

  return jsonOk({ boutiques: rows, jour });
}

/** POST ?orgId { name, lat?, lng?, rayonM?, horaireParJour?, joursFermes? } — nouvelle boutique. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return jsonError("Nom de boutique requis", 400);

  const horaireParJour = normalizeHoraireParJour(body?.horaireParJour);
  const joursFermes = normalizeJoursFermes(body?.joursFermes);
  const details = JSON.stringify({
    lat: typeof body?.lat === "number" ? body.lat : null,
    lng: typeof body?.lng === "number" ? body.lng : null,
    // Contrôle GPS ACTIVÉ PAR DÉFAUT : rayon 50 m autour de la boutique.
    rayonM: typeof body?.rayonM === "number" && body.rayonM > 0 ? Math.round(body.rayonM) : 50,
    horaireParJour,
    joursFermes,
  });

  const boutique = await db.unite.create({
    data: {
      organisationId: orgId,
      type: "BOUTIQUE",
      name,
      code: `BQE-${randomChars(4)}`,
      details,
    },
  });

  return jsonOk({ boutique: { id: boutique.id, name: boutique.name, code: boutique.code } }, 201);
}

/** PATCH ?orgId { id, name?, lat?, lng?, rayonM?, horaireParJour?, joursFermes?, active? } — PATRON. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "employes");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  if (typeof body?.id !== "string") return jsonError("id de boutique requis", 400);

  const boutique = await db.unite.findFirst({
    where: { id: body.id, organisationId: orgId, type: "BOUTIQUE" },
  });
  if (!boutique) return jsonError("Boutique introuvable", 404);

  const details = parseBoutiqueDetails(boutique.details);
  // lat/lng null explicites = effacement du contrôle GPS (pointage sans vérification).
  const nextDetails = {
    lat:
      body?.lat === null
        ? null
        : typeof body?.lat === "number"
          ? body.lat
          : details.lat,
    lng:
      body?.lng === null
        ? null
        : typeof body?.lng === "number"
          ? body.lng
          : details.lng,
    rayonM:
      typeof body?.rayonM === "number" && body.rayonM > 0
        ? Math.min(2000, Math.max(10, Math.round(body.rayonM)))
        : details.rayonM,
    horaireParJour:
      body?.horaireParJour !== undefined ? normalizeHoraireParJour(body.horaireParJour) : details.horaireParJour,
    // Jours de fermeture hebdomadaire : scan refusé toute la journée ces jours-là.
    joursFermes: body?.joursFermes !== undefined ? normalizeJoursFermes(body.joursFermes) : details.joursFermes,
  };

  const updated = await db.unite.update({
    where: { id: boutique.id },
    data: {
      ...(typeof body?.name === "string" && body.name.trim() ? { name: body.name.trim() } : {}),
      ...(typeof body?.active === "boolean" ? { active: body.active } : {}),
      details: JSON.stringify(nextDetails),
    },
  });

  return jsonOk({ boutique: { id: updated.id, updated: true } });
}
