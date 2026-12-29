import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { normalizePlate } from "@/lib/security";

/** GET /api/app/security — véhicules de mes logements + événements sécurité récents. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  if (logementIds.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const residenceId = memberships[0]?.logement.residenceId;
  if (!residenceId) return jsonError("Aucun logement rattaché.", 403);

  const [vehicules, evenements, sos] = await Promise.all([
    db.vehicule.findMany({
      where: { logementId: { in: logementIds } },
      include: { logement: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.securiteEvenement.findMany({
      where: { residenceId, OR: [{ logementId: { in: logementIds } }, { type: { in: ["VEHICULE_RECONNU", "VEHICULE_INCONNU"] } }] },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.sosAlerte.findMany({
      where: { logementId: { in: logementIds } },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { logement: { select: { name: true } } },
    }),
  ]);

  return jsonOk({
    vehicules: vehicules.map((v) => ({
      id: v.id,
      plate: v.plate,
      model: v.model,
      color: v.color,
      logementName: v.logement.name,
      createdAt: v.createdAt.toISOString(),
    })),
    evenements: evenements.map((e) => ({
      id: e.id,
      type: e.type,
      plate: e.plate,
      position: e.position,
      detail: e.detail,
      statut: e.statut,
      createdAt: e.createdAt.toISOString(),
    })),
    sos: sos.map((s) => ({
      id: s.id,
      type: s.type,
      position: s.position,
      statut: s.statut,
      prisEnChargePar: s.prisEnChargePar,
      prisEnChargeAt: s.prisEnChargeAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
      logementName: s.logement.name,
    })),
  });
}

/** POST /api/app/security — enregistrer un véhicule pour la reconnaissance plaque : { plate, model?, color?, logementId? } */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  let body: { plate?: string; model?: string; color?: string; logementId?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const plate = normalizePlate(body.plate ?? "");
  if (!/^[A-Z0-9-]{4,15}$/.test(plate)) return jsonError("Plaque invalide (format attendu : DK-1234-AB).");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const membership =
    (body.logementId && memberships.find((m) => m.logementId === body.logementId)) ||
    memberships.find((m) => m.isPrimary) ||
    memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const existing = await db.vehicule.findUnique({
    where: { residenceId_plate: { residenceId: membership.logement.residenceId, plate } },
  });
  if (existing) {
    if (existing.logementId !== membership.logementId) {
      return jsonError(`Cette plaque est déjà enregistrée pour ${existing.logementId ? "un autre logement" : "la résidence"}.`, 409);
    }
    return jsonOk({ ok: true, id: existing.id, alreadyRegistered: true });
  }

  const vehicule = await db.vehicule.create({
    data: {
      residenceId: membership.logement.residenceId,
      logementId: membership.logementId,
      userId: user.id,
      plate,
      model: body.model?.trim() || null,
      color: body.color?.trim() || null,
    },
  });

  return jsonOk({ ok: true, id: vehicule.id, plate }, 201);
}

/** DELETE /api/app/security — retirer un véhicule : { id } */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id) return jsonError("Identifiant requis.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const vehicule = await db.vehicule.findUnique({ where: { id: body.id } });
  if (!vehicule || !logementIds.includes(vehicule.logementId)) return jsonError("Véhicule introuvable.", 404);

  await db.vehicule.delete({ where: { id: vehicule.id } });
  return jsonOk({ ok: true });
}
