import { db } from "@/lib/db";
import { dateStr, minutesNow, slotsForEspace } from "@/lib/amenities";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { MAX_ACTIVE_RESERVATIONS } from "@/lib/constants";

/**
 * Création d'une réservation d'espace commun avec TOUTES les règles métier :
 * pénalité 48h, max 2 réservations actives, doublon, capacité → liste d'attente.
 * Utilisée par l'API /api/app/espaces/book ET par l'assistant IA (action "Réserve le tennis demain à 18h").
 */
export type BookingOutcome =
  | { ok: true; statut: "CONFIRMED" | "WAITLIST"; reservationId: string; espaceName: string; date: string; startMin: number; endMin: number }
  | { ok: false; error: string; status?: number };

export async function createReservationWithRules(
  userId: string,
  espaceId: string,
  date: string,
  startMin: number
): Promise<BookingOutcome> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Date invalide.", status: 400 };

  const memberships = await db.logementMember.findMany({
    where: { userId },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  if (memberships.length === 0) return { ok: false, error: "Aucun logement rattaché à votre compte.", status: 403 };
  const residence = memberships[0]?.logement.residence;
  if (!residence) return { ok: false, error: "Aucun logement rattaché.", status: 403 };
  if (residence.status === "SUSPENDED") return { ok: false, error: "Les services de la résidence sont suspendus.", status: 403 };

  const myLogementIds = memberships.map((m) => m.logementId);

  // Pénalité active ?
  const blocked = memberships
    .map((m) => m.logement.bookingBlockedUntil)
    .find((d) => d && d > new Date());
  if (blocked) {
    return {
      ok: false,
      error: `Réservation bloquée jusqu'au ${blocked.toISOString().slice(0, 10)} (pénalité de 48h après une annulation tardive).`,
      status: 403,
    };
  }

  const espace = await db.espace.findUnique({ where: { id: espaceId } });
  if (!espace || espace.residenceId !== residence.id) return { ok: false, error: "Espace introuvable.", status: 404 };
  if (!espace.active) return { ok: false, error: "Cet espace est momentanément indisponible.", status: 403 };

  const slot = slotsForEspace(espace).find((s) => s.startMin === Number(startMin));
  if (!slot) return { ok: false, error: "Créneau hors des horaires d'ouverture.", status: 400 };

  // Créneau passé ?
  const now = new Date();
  if (date < dateStr(now) || (date === dateStr(now) && slot.endMin <= minutesNow(now))) {
    return { ok: false, error: "Ce créneau est déjà passé.", status: 400 };
  }

  const logement = memberships[0]?.logement;
  if (!logement) return { ok: false, error: "Aucun logement rattaché.", status: 403 };

  // Max 2 réservations actives par logement (créneaux à venir)
  const activeCount = await db.reservation.count({
    where: {
      logementId: { in: myLogementIds },
      statut: { in: ["CONFIRMED", "USED"] },
      OR: [{ date: { gt: dateStr(now) } }, { date: dateStr(now), startMin: { gte: minutesNow(now) } }],
    },
  });
  if (activeCount >= MAX_ACTIVE_RESERVATIONS) {
    return {
      ok: false,
      error: `Limite atteinte : ${MAX_ACTIVE_RESERVATIONS} réservations actives maximum par logement. Annulez une réservation pour en créer une nouvelle.`,
      status: 403,
    };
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
  if (dup) return { ok: false, error: "Votre logement a déjà une réservation sur ce créneau.", status: 403 };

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

  const fmt = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  if (statut === "CONFIRMED") {
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(logement.id),
      title: `Réservation confirmée : ${espace.name}`,
      body: `${fmt(slot.startMin)}-${fmt(slot.endMin)} le ${date}. Votre QR est disponible dans Mes réservations.`,
      type: "RESERVATION",
    });
  } else {
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(logement.id),
      title: `Liste d'attente : ${espace.name}`,
      body: `Le créneau ${fmt(slot.startMin)} du ${date} est complet. Vous êtes en liste d'attente : si quelqu'un annule, le créneau vous sera automatiquement attribué.`,
      type: "RESERVATION",
    });
  }

  return {
    ok: true,
    statut,
    reservationId: reservation.id,
    espaceName: espace.name,
    date,
    startMin: slot.startMin,
    endMin: slot.endMin,
  };
}

/** Créneaux encore libres pour un espace un jour donné (pour les suggestions de l'assistant). */
export function availableSlotsForDate(espace: { openHour: number; closeHour: number; slotMinutes: number; capacity: number }, reservations: { startMin: number; statut: string }[]) {
  const slots = slotsForEspace({ openHour: espace.openHour, closeHour: espace.closeHour, slotMinutes: espace.slotMinutes });
  return slots.filter((s) => {
    const taken = reservations.filter((r) => r.startMin === s.startMin && ["CONFIRMED", "USED"].includes(r.statut)).length;
    return taken < espace.capacity;
  });
}
