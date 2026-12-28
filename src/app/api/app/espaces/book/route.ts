import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { dateStr, slotsForEspace, minutesNow } from "@/lib/amenities";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { MAX_ACTIVE_RESERVATIONS } from "@/lib/constants";

/** POST /api/app/espaces/book — réserver un créneau (ou rejoindre la liste d'attente si complet). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  let body: { espaceId?: string; date?: string; startMin?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.espaceId || !body.date || body.startMin === undefined) {
    return jsonError("Espace, date et créneau requis.");
  }
  const date = body.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return jsonError("Date invalide.");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché à votre compte.", 403);
  const residence = memberships[0]?.logement.residence;
  if (!residence) return jsonError("Aucun logement rattaché.", 403);
  if (residence.status === "SUSPENDED") return jsonError("Les services de la résidence sont suspendus.", 403);

  const myLogementIds = memberships.map((m) => m.logementId);

  // Pénalité active ?
  const blocked = memberships
    .map((m) => m.logement.bookingBlockedUntil)
    .find((d) => d && d > new Date());
  if (blocked) {
    return jsonError(
      `Réservation bloquée jusqu'au ${blocked.toISOString().slice(0, 10)} (pénalité de 48h après une annulation tardive).`,
      403
    );
  }

  const espace = await db.espace.findUnique({ where: { id: body.espaceId } });
  if (!espace || espace.residenceId !== residence.id) return jsonError("Espace introuvable.", 404);
  if (!espace.active) return jsonError("Cet espace est momentanément indisponible.");

  const slot = slotsForEspace(espace).find((s) => s.startMin === Number(body.startMin));
  if (!slot) return jsonError("Créneau hors des horaires d'ouverture.");

  // Créneau passé ?
  const now = new Date();
  if (date < dateStr(now) || (date === dateStr(now) && slot.endMin <= minutesNow(now))) {
    return jsonError("Ce créneau est déjà passé.");
  }

  // Choix du logement (principal d'abord)
  const logement = memberships.find((m) => m.isPrimary)?.logement ?? memberships[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  // Max 2 réservations actives par logement (créneaux à venir)
  const activeCount = await db.reservation.count({
    where: {
      logementId: { in: myLogementIds },
      statut: { in: ["CONFIRMED", "USED"] },
      OR: [{ date: { gt: dateStr(now) } }, { date: dateStr(now), startMin: { gte: minutesNow(now) } }],
    },
  });
  if (activeCount >= MAX_ACTIVE_RESERVATIONS) {
    return jsonError(
      `Limite atteinte : ${MAX_ACTIVE_RESERVATIONS} réservations actives maximum par logement. Annulez une réservation pour en créer une nouvelle.`,
      403
    );
  }

  // Déjà réservé ce créneau par ce logement ?
  const dup = await db.reservation.findFirst({
    where: {
      espaceId: espace.id,
      date,
      startMin: slot.startMin,
      logementId: { in: myLogementIds },
      statut: { in: ["CONFIRMED", "USED", "WAITLIST"] },
    },
  });
  if (dup) return jsonError("Votre logement a déjà une réservation sur ce créneau.");

  const capacityTaken = await db.reservation.count({
    where: { espaceId: espace.id, date, startMin: slot.startMin, statut: { in: ["CONFIRMED", "USED"] } },
  });

  const statut = capacityTaken < espace.capacity ? "CONFIRMED" : "WAITLIST";
  const reservation = await db.reservation.create({
    data: {
      espaceId: espace.id,
      logementId: logement.id,
      date,
      startMin: slot.startMin,
      endMin: slot.endMin,
      statut,
      qrCode: `RES-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`,
    },
  });

  if (statut === "CONFIRMED") {
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(logement.id),
      title: `Réservation confirmée : ${espace.name}`,
      body: `${Math.floor(slot.startMin / 60)}h${String(slot.startMin % 60).padStart(2, "0")}-${Math.floor(slot.endMin / 60)}h${String(slot.endMin % 60).padStart(2, "0")} le ${date}. Votre QR est disponible dans Mes réservations.`,
      type: "RESERVATION",
    });
    return jsonOk({ ok: true, statut, reservationId: reservation.id }, 201);
  }

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(logement.id),
    title: `Liste d'attente : ${espace.name}`,
    body: `Le créneau ${Math.floor(slot.startMin / 60)}h${String(slot.startMin % 60).padStart(2, "0")} du ${date} est complet. Vous êtes en liste d'attente : si quelqu'un annule, le créneau vous sera automatiquement attribué.`,
    type: "RESERVATION",
  });
  return jsonOk({ ok: true, statut, reservationId: reservation.id }, 201);
}
