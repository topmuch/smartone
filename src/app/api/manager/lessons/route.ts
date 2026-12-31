import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { COURS_CATEGORIES } from "@/lib/constants";
import { parseDisponibilites, type Disponibilites } from "@/lib/amenities";
import { requireResidenceModule } from "@/core/modules";

/** Valide les disponibilités envoyées par le syndic : { "1": {startHour,endHour}, … }. */
function sanitizeDisponibilites(raw: unknown): string {
  const dispo: Disponibilites = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const parsed = parseDisponibilites(JSON.stringify(raw));
    Object.assign(dispo, parsed);
  }
  return JSON.stringify(dispo);
}

/** GET /api/manager/lessons — prestataires de la résidence (validés + en attente). */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "cours");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const prestataires = await db.coursPrestataire.findMany({
    where: { residenceId: user.residenceId },
    include: { _count: { select: { reservations: true, avis: true } } },
    orderBy: { createdAt: "desc" },
  });

  return jsonOk({
    prestataires: prestataires.map((p) => ({
      id: p.id,
      name: p.name,
      photo: p.photo,
      categories: JSON.parse(p.categories) as string[],
      pricePerHour: p.pricePerHour,
      bio: p.bio,
      disponibilites: parseDisponibilites(p.disponibilites),
      isValidated: p.isValidated,
      rating: p.rating,
      ratingCount: p.ratingCount,
      reservationsCount: p._count.reservations,
      avisCount: p._count.avis,
    })),
  });
}

/** POST /api/manager/lessons — ajouter un prestataire. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "cours");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: { name?: string; categories?: string[]; pricePerHour?: number; bio?: string; photo?: string; disponibilites?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  if (!name || name.length > 80) return jsonError("Nom requis (80 caractères max).");
  const categories = (body.categories ?? []).filter((c) => (Object.values(COURS_CATEGORIES) as string[]).includes(c));
  if (categories.length === 0) return jsonError("Choisissez au moins une matière.");
  if (body.photo && body.photo.length > 700_000) return jsonError("Photo trop volumineuse.");

  const prestataire = await db.coursPrestataire.create({
    data: {
      residenceId: user.residenceId,
      name,
      photo: body.photo ?? null,
      categories: JSON.stringify(categories),
      pricePerHour: Math.max(500, Math.min(200_000, Math.round(Number(body.pricePerHour) || 5000))),
      bio: body.bio?.trim() || null,
      disponibilites: sanitizeDisponibilites(body.disponibilites),
      isValidated: true, // ajouté directement par le syndic = validé
    },
  });

  return jsonOk({ ok: true, id: prestataire.id }, 201);
}

/** PATCH /api/manager/lessons — valider / suspendre / modifier un prestataire. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "cours");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: { id?: string; isValidated?: boolean; pricePerHour?: number; bio?: string; disponibilites?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id) return jsonError("Prestataire manquant.");

  const prestataire = await db.coursPrestataire.findUnique({ where: { id: body.id } });
  if (!prestataire || prestataire.residenceId !== user.residenceId) return jsonError("Prestataire introuvable.", 404);

  await db.coursPrestataire.update({
    where: { id: prestataire.id },
    data: {
      isValidated: body.isValidated !== undefined ? Boolean(body.isValidated) : prestataire.isValidated,
      pricePerHour:
        body.pricePerHour !== undefined
          ? Math.max(500, Math.min(200_000, Math.round(Number(body.pricePerHour))))
          : prestataire.pricePerHour,
      bio: body.bio !== undefined ? body.bio.trim() || null : prestataire.bio,
      ...(body.disponibilites !== undefined ? { disponibilites: sanitizeDisponibilites(body.disponibilites) } : {}),
    },
  });
  return jsonOk({ ok: true });
}

/** DELETE /api/manager/lessons?id=... — retirer un prestataire. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "cours");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Prestataire manquant.");

  const prestataire = await db.coursPrestataire.findUnique({ where: { id } });
  if (!prestataire || prestataire.residenceId !== user.residenceId) return jsonError("Prestataire introuvable.", 404);

  await db.$transaction([
    db.coursAvis.deleteMany({ where: { prestataireId: id } }),
    db.coursPack.deleteMany({ where: { prestataireId: id } }),
    db.coursReservation.deleteMany({ where: { prestataireId: id } }),
    db.coursPrestataire.delete({ where: { id } }),
  ]);
  return jsonOk({ ok: true });
}
