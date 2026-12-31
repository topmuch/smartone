import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireResidenceModule } from "@/core/modules";

/** GET /api/manager/espaces — liste des espaces de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "espaces");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const espaces = await db.espace.findMany({
    where: { residenceId: user.residenceId },
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { reservations: { where: { statut: { in: ["CONFIRMED", "USED"] } } } } } },
  });

  return jsonOk({
    espaces: espaces.map((e) => ({
      id: e.id,
      name: e.name,
      icon: e.icon,
      capacity: e.capacity,
      openHour: e.openHour,
      closeHour: e.closeHour,
      slotMinutes: e.slotMinutes,
      active: e.active,
      totalReservations: e._count.reservations,
    })),
  });
}

/** POST /api/manager/espaces — créer un espace commun. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "espaces");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: { name?: string; icon?: string; capacity?: number; openHour?: number; closeHour?: number; slotMinutes?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  if (!name) return jsonError("Le nom de l'espace est requis.");
  if (name.length > 60) return jsonError("Nom trop long (60 caractères max).");

  const capacity = Math.max(1, Math.min(50, Number(body.capacity) || 1));
  const openHour = Math.max(0, Math.min(23, Number(body.openHour ?? 8)));
  const closeHour = Math.max(openHour + 1, Math.min(24, Number(body.closeHour ?? 22)));
  const slotMinutes = Math.max(30, Math.min(480, Number(body.slotMinutes) || 120));

  const espace = await db.espace.create({
    data: {
      residenceId: user.residenceId,
      name,
      icon: body.icon?.trim() || "Waves",
      capacity,
      openHour,
      closeHour,
      slotMinutes,
    },
  });

  return jsonOk({ ok: true, id: espace.id }, 201);
}

/** PATCH /api/manager/espaces — modifier un espace. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "espaces");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: { id?: string; name?: string; icon?: string; capacity?: number; openHour?: number; closeHour?: number; slotMinutes?: number; active?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id) return jsonError("Identifiant de l'espace manquant.");

  const espace = await db.espace.findUnique({ where: { id: body.id } });
  if (!espace || espace.residenceId !== user.residenceId) return jsonError("Espace introuvable.", 404);

  const openHour = body.openHour !== undefined ? Math.max(0, Math.min(23, Number(body.openHour))) : espace.openHour;
  const closeHour =
    body.closeHour !== undefined ? Math.max(openHour + 1, Math.min(24, Number(body.closeHour))) : espace.closeHour;

  await db.espace.update({
    where: { id: espace.id },
    data: {
      name: body.name?.trim() || espace.name,
      icon: body.icon?.trim() || espace.icon,
      capacity: body.capacity !== undefined ? Math.max(1, Math.min(50, Number(body.capacity))) : espace.capacity,
      openHour,
      closeHour,
      slotMinutes: body.slotMinutes !== undefined ? Math.max(30, Math.min(480, Number(body.slotMinutes))) : espace.slotMinutes,
      active: body.active !== undefined ? Boolean(body.active) : espace.active,
    },
  });

  return jsonOk({ ok: true });
}

/** DELETE /api/manager/espaces?id=... — supprimer un espace (avec ses réservations). */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "espaces");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de l'espace manquant.");

  const espace = await db.espace.findUnique({ where: { id } });
  if (!espace || espace.residenceId !== user.residenceId) return jsonError("Espace introuvable.", 404);

  await db.$transaction([
    db.reservationScan.deleteMany({ where: { reservation: { espaceId: id } } }),
    db.reservation.deleteMany({ where: { espaceId: id } }),
    db.espace.delete({ where: { id } }),
  ]);

  return jsonOk({ ok: true });
}
