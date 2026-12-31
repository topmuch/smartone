import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { minutesNow } from "@/lib/amenities";
import { createCheckout, isMobilePaymentConfigured } from "@/lib/payments";
import { requireResidentModule } from "@/core/modules";

/** PATCH /api/app/lessons/reservations/[id] — annuler, terminer, ou (re)lancer le paiement d'une réservation en attente. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { action?: string; moyen?: string };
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
    if (!["CONFIRMED", "PENDING"].includes(reservation.statut)) return jsonError("Réservation déjà traitée.");
    // Si elle consommait un pack → rembourser la séance
    if (reservation.packId) {
      await db.coursPack.update({ where: { id: reservation.packId }, data: { used: { decrement: 1 } } }).catch(() => undefined);
    }
    await db.coursReservation.update({ where: { id }, data: { statut: "CANCELLED" } });
    return jsonOk({ ok: true });
  }

  if (body.action === "pay") {
    // (Re)lancer le paiement réel d'une réservation en attente (session opérateur expirée ou retry)
    if (reservation.statut !== "PENDING") return jsonError("Cette réservation n'est plus en attente de paiement.");
    const payment = reservation.paymentRef ? await db.payment.findUnique({ where: { reference: reservation.paymentRef } }) : null;
    if (!payment) return jsonError("Paiement introuvable pour cette réservation.");
    if (payment.status === "PAID") return jsonOk({ ok: true, alreadyPaid: true, checkoutUrl: payment.checkoutUrl });
    const moyen = payment.moyen === "OM" ? "OM" : "WAVE";
    if (!isMobilePaymentConfigured(moyen)) {
      return jsonError("Moyen de paiement non configuré sur le serveur.", 503);
    }
    const origin = new URL(request.url).origin;
    const checkout = await createCheckout(moyen, {
      montantXof: payment.montant,
      clientReference: payment.reference,
      successUrl: `${origin}/api/payments/callback?ref=${payment.reference}`,
      errorUrl: `${origin}/app/lessons?payment=FAILED`,
    });
    await db.payment.update({
      where: { id: payment.id },
      data: { provider: checkout.provider, providerSessionId: checkout.providerSessionId, payToken: checkout.payToken ?? null, checkoutUrl: checkout.checkoutUrl, status: "PENDING" },
    });
    return jsonOk({ ok: true, checkoutUrl: checkout.checkoutUrl });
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

  return jsonError("Action inconnue (cancel, pay ou complete).");
}

/** POST /api/app/lessons/reservations/[id] — noter le cours (1 à 5) après la séance. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;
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
