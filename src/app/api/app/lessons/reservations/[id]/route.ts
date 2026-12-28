import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { minutesNow } from "@/lib/amenities";

/** PATCH /api/app/lessons/reservations/[id] — annuler ou terminer une réservation de cours. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  let body: { action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const reservation = await db.coursReservation.findUnique({ where: { id }, include: { prestataire: true } });
  if (!reservation || !logementIds.includes(reservation.logementId)) return jsonError("Réservation introuvable.", 404);

  if (body.action === "cancel") {
    if (reservation.statut !== "CONFIRMED") return jsonError("Réservation déjà traitée.");
    // Si elle consommait un pack → rembourser la séance
    if (reservation.packId) {
      await db.coursPack.update({ where: { id: reservation.packId }, data: { used: { decrement: 1 } } }).catch(() => undefined);
    }
    await db.coursReservation.update({ where: { id }, data: { statut: "CANCELLED" } });
    return jsonOk({ ok: true });
  }

  if (body.action === "complete") {
    if (reservation.statut !== "CONFIRMED") return jsonError("Réservation déjà traitée.");
    const now = new Date();
    const isPast = reservation.date < now.toISOString().slice(0, 10) || (reservation.date === now.toISOString().slice(0, 10) && reservation.endMin <= minutesNow(now));
    if (!isPast) return jsonError("Le cours n'a pas encore eu lieu.");
    await db.coursReservation.update({ where: { id }, data: { statut: "DONE" } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(reservation.logementId),
      title: "Cours terminé",
      body: `Notez ${reservation.prestataire.name} de 1 à 5 — votre avis aide les voisins à choisir.`,
      type: "LESSON",
    });
    return jsonOk({ ok: true });
  }

  return jsonError("Action inconnue (cancel ou complete).");
}

/** POST /api/app/lessons/reservations/[id] — noter le cours (1 à 5) après la séance. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  let body: { rating?: number; comment?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const rating = Math.round(Number(body.rating));
  if (!(rating >= 1 && rating <= 5)) return jsonError("Note invalide (1 à 5).");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const reservation = await db.coursReservation.findUnique({
    where: { id },
    include: { prestataire: true, logement: true, avis: true },
  });
  if (!reservation || !logementIds.includes(reservation.logementId)) return jsonError("Réservation introuvable.", 404);
  if (reservation.statut !== "DONE") return jsonError("Marquez d'abord le cours comme terminé.");
  if (reservation.avis) return jsonError("Vous avez déjà noté ce cours.");

  await db.coursAvis.create({
    data: {
      reservationId: reservation.id,
      prestataireId: reservation.prestataireId,
      rating,
      comment: body.comment?.trim() || null,
      authorName: user.name,
      logementName: reservation.logement.name,
    },
  });

  // Recalcul de la note moyenne du prof
  const agg = await db.coursAvis.aggregate({ where: { prestataireId: reservation.prestataireId }, _avg: { rating: true }, _count: true });
  await db.coursPrestataire.update({
    where: { id: reservation.prestataireId },
    data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10, ratingCount: agg._count },
  });

  return jsonOk({ ok: true }, 201);
}
