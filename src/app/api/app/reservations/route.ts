import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { dateStr, slotDateTime, minutesNow } from "@/lib/amenities";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { CANCEL_FREE_HOURS, PENALTY_HOURS } from "@/lib/constants";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/reservations — réservations à venir et passées des logements du résident. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "espaces");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const reservations = await db.reservation.findMany({
    where: { logementId: { in: logementIds } },
    include: { espace: true, logement: true },
    orderBy: [{ date: "desc" }, { startMin: "desc" }],
    take: 60,
  });

  const now = new Date();
  const today = dateStr(now);
  const nowMin = minutesNow(now);

  return jsonOk({
    reservations: reservations.map((r) => ({
      id: r.id,
      espaceId: r.espaceId,
      espaceName: r.espace.name,
      icon: r.espace.icon,
      logementName: r.logement.name,
      date: r.date,
      startMin: r.startMin,
      endMin: r.endMin,
      statut: r.statut,
      qrCode: r.qrCode,
      checkedIn: r.checkedIn,
      isFuture: r.date > today || (r.date === today && r.endMin > nowMin),
    })),
  });
}

/** PATCH /api/app/reservations — annuler une réservation (pénalité 48h si moins de 2h avant). */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "espaces");
  if (moduleError) return moduleError;

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id) return jsonError("Réservation manquante.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const reservation = await db.reservation.findUnique({
    where: { id: body.id },
    include: { espace: true, logement: true },
  });
  if (!reservation || !logementIds.includes(reservation.logementId)) {
    return jsonError("Réservation introuvable.", 404);
  }
  if (["CANCELLED", "MISSED"].includes(reservation.statut)) {
    return jsonError("Réservation déjà annulée.");
  }

  const now = new Date();
  const start = slotDateTime(reservation.date, reservation.startMin);
  const hoursBefore = (start.getTime() - now.getTime()) / 3_600_000;
  const wasConfirmed = reservation.statut === "CONFIRMED" || reservation.statut === "USED";
  const isFuture = start > now;

  let penalized = false;
  if (isFuture && hoursBefore < CANCEL_FREE_HOURS) {
    // Annulation tardive → pénalité 48h
    penalized = true;
    const blockedUntil = new Date(now.getTime() + PENALTY_HOURS * 3_600_000);
    await db.reservation.update({ where: { id: reservation.id }, data: { statut: "CANCELLED" } });
    await db.logement.update({
      where: { id: reservation.logementId },
      data: { bookingBlockedUntil: blockedUntil },
    });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(reservation.logementId),
      title: "Pénalité : réservations bloquées 48h",
      body: `Annulation à moins de ${CANCEL_FREE_HOURS}h du créneau (${reservation.espace.name}). Aucune nouvelle réservation possible jusqu'au ${blockedUntil.toISOString().slice(0, 10)} ${blockedUntil.toISOString().slice(11, 16)}.`,
      type: "RESERVATION",
    });
  } else {
    await db.reservation.update({ where: { id: reservation.id }, data: { statut: "CANCELLED" } });
  }

  // Libération du créneau : promouvoir le premier de la liste d'attente
  if (wasConfirmed) {
    const takenAfter = await db.reservation.count({
      where: { espaceId: reservation.espaceId, date: reservation.date, startMin: reservation.startMin, statut: { in: ["CONFIRMED", "USED"] } },
    });
    if (takenAfter < reservation.espace.capacity) {
      const next = await db.reservation.findFirst({
        where: {
          espaceId: reservation.espaceId,
          date: reservation.date,
          startMin: reservation.startMin,
          statut: "WAITLIST",
        },
        orderBy: { createdAt: "asc" },
        include: { espace: true, logement: true },
      });
      if (next) {
        await db.reservation.update({ where: { id: next.id }, data: { statut: "CONFIRMED", reminderSent: false } });
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(next.logementId),
          title: `Place libérée : ${next.espace.name}`,
          body: `Une annulation vient de libérer le créneau ${Math.floor(next.startMin / 60)}h${String(next.startMin % 60).padStart(2, "0")} du ${next.date}. Votre réservation est confirmée — QR disponible dans Mes réservations.`,
          type: "RESERVATION",
        });
      }
    }
  }

  return jsonOk({ ok: true, penalized });
}
