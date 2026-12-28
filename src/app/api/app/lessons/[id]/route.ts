import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { generateCoursCode } from "@/lib/qr";
import { COURS_CATEGORIES } from "@/lib/constants";
import { minutesNow } from "@/lib/amenities";

/** GET /api/app/lessons/[id] — fiche du prof (avis visibles par les voisins). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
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
 * POST /api/app/lessons/[id]/book — réserver un créneau.
 * Utilise une séance du pack 10 cours si disponible, sinon paiement direct (simulé).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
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

  // Conflit de planning du prof ?
  const conflict = await db.coursReservation.findFirst({
    where: { prestataireId: id, date, statut: "CONFIRMED", startMin: { lt: endMin }, endMin: { gt: startMin } },
  });
  if (conflict) return jsonError("Ce créneau est déjà réservé pour ce prof.");

  // Pack actif pour ce logement et ce prof ?
  const pack = await db.coursPack.findFirst({
    where: { logementId: logement.id, prestataireId: id },
    orderBy: { createdAt: "desc" },
  });
  const usePack = pack && pack.used < pack.sessions;

  let paymentRef: string | null = null;
  if (!usePack) {
    const moyen = body.moyen === "OM" ? "OM" : "WAVE";
    const amount = prestataire.pricePerHour * hours;
    paymentRef = `${moyen}-CRS-${Date.now().toString(36).toUpperCase()}`;
    void amount;
    void moyen;
  }

  const reservation = await db.coursReservation.create({
    data: {
      prestataireId: id,
      logementId: logement.id,
      authorId: user.id,
      date,
      startMin,
      endMin,
      statut: "CONFIRMED",
      qrCode: generateCoursCode(),
      packId: usePack ? pack.id : null,
      paymentRef,
    },
  });
  if (usePack) {
    await db.coursPack.update({ where: { id: pack.id }, data: { used: { increment: 1 } } });
  }

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(logement.id),
    title: `Cours confirmé : ${prestataire.name}`,
    body: `${startHour}h${startHour ? "" : ""} le ${date} (${hours}h). ${usePack ? `Pack : ${pack.sessions - pack.used - 1} séance(s) restante(s).` : `Paiement ${paymentRef?.slice(0, 3) === "OM" ? "Orange Money" : "Wave"} confirmé.`} Le QR d'accès visiteur du prof est dans Mes réservations.`,
    type: "LESSON",
  });

  return jsonOk({ ok: true, id: reservation.id, qrCode: reservation.qrCode, usedPack: Boolean(usePack) }, 201);
}

/** POST /api/app/lessons/[id]/pack — acheter un pack de 10 cours (paiement simulé). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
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
  const price = prestataire.pricePerHour * 10 * 0.9; // pack = 10 cours à -10%
  const paymentRef = `${moyen}-PACK-${Date.now().toString(36).toUpperCase()}`;

  const pack = await db.coursPack.create({
    data: {
      logementId: logement.id,
      prestataireId: id,
      sessions: 10,
      used: 0,
      price: Math.round(price),
      paymentRef,
    },
  });

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(logement.id),
    title: "Pack 10 cours activé",
    body: `Pack de 10 cours avec ${prestataire.name} acheté : ${Math.round(price).toLocaleString("fr-FR")} FCFA via ${moyen === "WAVE" ? "Wave" : "Orange Money"}. Réf : ${paymentRef}.`,
    type: "LESSON",
  });

  return jsonOk({ ok: true, packId: pack.id, price: Math.round(price), paymentRef }, 201);
}
