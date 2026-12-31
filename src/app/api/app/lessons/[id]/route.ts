import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { generateCoursCode } from "@/lib/qr";
import { COURS_CATEGORIES } from "@/lib/constants";
import { minutesNow, parseDisponibilites, dispoForDate, isoWeekday } from "@/lib/amenities";
import { createCheckout, generatePaymentRef, isMobilePaymentConfigured } from "@/lib/payments";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/lessons/[id] — fiche du prof (avis visibles par les voisins). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const prestataire = await db.coursPrestataire.findUnique({
    where: { id },
    include: { avis: { orderBy: { createdAt: "desc" }, take: 20 } },
  });
  const residenceId = memberships[0]?.logement.residenceId;
  if (!prestataire || prestataire.residenceId !== residenceId || !prestataire.isValidated) {
    return jsonError("Prof introuvable dans votre résidence.", 404);
  }

  return jsonOk({
    prestataire: {
      id: prestataire.id,
      name: prestataire.name,
      photo: prestataire.photo,
      categories: (JSON.parse(prestataire.categories) as string[]).filter((c: string) => (Object.values(COURS_CATEGORIES) as string[]).includes(c)),
      pricePerHour: prestataire.pricePerHour,
      bio: prestataire.bio,
      rating: prestataire.rating,
      ratingCount: prestataire.ratingCount,
      disponibilites: parseDisponibilites(prestataire.disponibilites),
    },
    avis: prestataire.avis.map((a) => ({
      id: a.id,
      rating: a.rating,
      comment: a.comment,
      authorName: a.authorName,
      logementName: a.logementName,
      createdAt: a.createdAt.toISOString(),
    })),
  });
}

/**
 * POST /api/app/lessons/[id] — réserver un créneau.
 * Créneau validé contre les disponibilités du prof. Pack 10 cours utilisé si disponible,
 * sinon paiement direct RÉEL Wave / OM (réservation PENDING jusqu'à confirmation opérateur).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { date?: string; startHour?: number; hours?: number; moyen?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const date = body.date ?? "";
  const startHour = Number(body.startHour);
  const hours = Math.max(1, Math.min(4, Number(body.hours) || 1));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(startHour >= 0 && startHour <= 23)) {
    return jsonError("Date et heure de début requises.");
  }
  const startMin = startHour * 60;
  const endMin = startMin + hours * 60;
  const now = new Date();
  const isPast = date < now.toISOString().slice(0, 10) || (date === now.toISOString().slice(0, 10) && endMin <= minutesNow(now));
  if (isPast) return jsonError("Ce créneau est déjà passé.");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const residenceId = memberships[0]?.logement.residenceId;
  if (!residenceId) return jsonError("Aucun logement rattaché.", 403);
  const logement = memberships.find((m) => m.isPrimary)?.logement ?? memberships[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  const prestataire = await db.coursPrestataire.findUnique({ where: { id } });
  if (!prestataire || prestataire.residenceId !== residenceId || !prestataire.isValidated) {
    return jsonError("Prof introuvable.", 404);
  }

  // Le créneau doit être dans les disponibilités du prof
  const dispo = dispoForDate(parseDisponibilites(prestataire.disponibilites), date);
  if (startHour < dispo.startHour || startHour + hours > dispo.endHour) {
    return jsonError(
      `${prestataire.name} n'est pas disponible le ${isoWeekday(date) === 7 ? "dimanche" : ""} à ${startHour}h — disponibilités ce jour : ${dispo.startHour}h-${dispo.endHour}h.`
        .replace("le  à", "à")
    );
  }

  // Conflit de planning du prof ? (confirmé, ou en attente de paiement depuis moins de 30 min)
  const dayReservations = await db.coursReservation.findMany({
    where: { prestataireId: id, date, statut: { in: ["CONFIRMED", "PENDING"] } },
    select: { startMin: true, endMin: true, statut: true, createdAt: true },
  });
  const pendingCutoff = now.getTime() - 30 * 60_000;
  const conflict = dayReservations.find(
    (r) =>
      r.startMin < endMin &&
      r.endMin > startMin &&
      (r.statut === "CONFIRMED" || (r.statut === "PENDING" && r.createdAt.getTime() > pendingCutoff))
  );
  if (conflict) return jsonError("Ce créneau est déjà réservé pour ce prof.");

  // Pack actif pour ce logement et ce prof ?
  const pack = await db.coursPack.findFirst({
    where: { logementId: logement.id, prestataireId: id },
    orderBy: { createdAt: "desc" },
  });
  const usePack = Boolean(pack && pack.used < pack.sessions);

  let paymentRef: string | null = null;
  let checkoutUrl: string | null = null;
  let statut = "PENDING";

  if (usePack) {
    statut = "CONFIRMED";
  } else {
    const moyen = body.moyen === "OM" ? "OM" : "WAVE";
    if (!isMobilePaymentConfigured(moyen)) {
      return jsonError(
        moyen === "WAVE"
          ? "Wave n'est pas configuré sur le serveur : la clé marchande WAVE_API_KEY est requise pour encaisser réellement. Achetez un pack 10 cours ou configurez la clé."
          : "Orange Money n'est pas configuré sur le serveur : OM_CLIENT_ID, OM_CLIENT_SECRET et OM_MERCHANT_KEY sont requis.",
        503
      );
    }
    const amount = prestataire.pricePerHour * hours;
    paymentRef = generatePaymentRef(moyen);
    const origin = new URL(request.url).origin;
    const checkout = await createCheckout(moyen, {
      montantXof: amount,
      clientReference: paymentRef,
      successUrl: `${origin}/api/payments/callback?ref=${paymentRef}`,
      errorUrl: `${origin}/app/lessons?payment=FAILED`,
    });
    checkoutUrl = checkout.checkoutUrl;

    const reservation = await db.coursReservation.create({
      data: {
        prestataireId: id,
        logementId: logement.id,
        authorId: user.id,
        date,
        startMin,
        endMin,
        statut: "PENDING",
        qrCode: generateCoursCode(),
        packId: null,
        paymentRef,
      },
    });
    await db.payment.create({
      data: {
        moyen,
        reference: paymentRef,
        status: "PENDING",
        provider: checkout.provider,
        providerSessionId: checkout.providerSessionId,
        payToken: checkout.payToken ?? null,
        checkoutUrl,
        montant: amount,
        payePar: user.name,
        intent: "COURS_RESERVATION",
        coursPrestataireId: id,
        coursLogementId: logement.id,
        coursAuthorId: user.id,
        coursDate: date,
        coursStartHour: startHour,
        coursHours: hours,
      },
    });
    return jsonOk(
      { ok: true, id: reservation.id, qrCode: reservation.qrCode, usedPack: false, paymentRef, checkoutUrl, pendingPayment: true },
      201
    );
  }

  const reservation = await db.coursReservation.create({
    data: {
      prestataireId: id,
      logementId: logement.id,
      authorId: user.id,
      date,
      startMin,
      endMin,
      statut,
      qrCode: generateCoursCode(),
      packId: usePack ? pack!.id : null,
      paymentRef,
    },
  });
  if (usePack) {
    await db.coursPack.update({ where: { id: pack!.id }, data: { used: { increment: 1 } } });
  }

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(logement.id),
    title: `Cours confirmé : ${prestataire.name}`,
    body: `${startHour}h00 le ${date} (${hours}h). Pack : ${pack!.sessions - pack!.used - 1} séance(s) restante(s). Le QR d'accès visiteur du prof est dans Mes cours.`,
    type: "LESSON",
  });

  return jsonOk({ ok: true, id: reservation.id, qrCode: reservation.qrCode, usedPack: true }, 201);
}

/** PUT /api/app/lessons/[id]?moyen= — acheter un pack de 10 cours (paiement RÉEL, pack créé à la confirmation). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const residenceId = memberships[0]?.logement.residenceId;
  if (!residenceId) return jsonError("Aucun logement rattaché.", 403);
  const logement = memberships.find((m) => m.isPrimary)?.logement ?? memberships[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  const prestataire = await db.coursPrestataire.findUnique({ where: { id } });
  if (!prestataire || prestataire.residenceId !== residenceId || !prestataire.isValidated) {
    return jsonError("Prof introuvable.", 404);
  }

  const moyen = new URL(request.url).searchParams.get("moyen") === "OM" ? "OM" : "WAVE";
  if (!isMobilePaymentConfigured(moyen)) {
    return jsonError(
      moyen === "WAVE"
        ? "Wave n'est pas configuré sur le serveur : la clé marchande WAVE_API_KEY est requise pour encaisser réellement."
        : "Orange Money n'est pas configuré sur le serveur : OM_CLIENT_ID, OM_CLIENT_SECRET et OM_MERCHANT_KEY sont requis.",
      503
    );
  }
  const price = Math.round(prestataire.pricePerHour * 10 * 0.9); // pack = 10 cours à -10%
  const paymentRef = generatePaymentRef(moyen);
  const origin = new URL(request.url).origin;
  const checkout = await createCheckout(moyen, {
    montantXof: price,
    clientReference: paymentRef,
    successUrl: `${origin}/api/payments/callback?ref=${paymentRef}`,
    errorUrl: `${origin}/app/lessons?payment=FAILED`,
  });

  await db.payment.create({
    data: {
      moyen,
      reference: paymentRef,
      status: "PENDING",
      provider: checkout.provider,
      providerSessionId: checkout.providerSessionId,
      payToken: checkout.payToken ?? null,
      checkoutUrl: checkout.checkoutUrl,
      montant: price,
      payePar: user.name,
      intent: "COURS_PACK",
      coursPrestataireId: id,
      coursLogementId: logement.id,
      coursAuthorId: user.id,
    },
  });

  return jsonOk({ ok: true, price, paymentRef, checkoutUrl: checkout.checkoutUrl }, 201);
}
