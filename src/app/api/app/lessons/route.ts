import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { dateStr, parseDisponibilites } from "@/lib/amenities";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/lessons — profs validés de la résidence + packs + mes réservations. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "cours");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonOk({ prestataires: [], packs: [], reservations: [] });
  const residenceId = memberships[0]?.logement.residence.id;
  if (!residenceId) return jsonOk({ prestataires: [], packs: [], reservations: [] });
  const logementIds = memberships.map((m) => m.logementId);

  const [prestataires, packs, reservations] = await Promise.all([
    db.coursPrestataire.findMany({
      where: { residenceId, isValidated: true },
      include: { avis: { orderBy: { createdAt: "desc" }, take: 3 } },
      orderBy: [{ rating: "desc" }, { name: "asc" }],
    }),
    db.coursPack.findMany({
      where: { logementId: { in: logementIds } },
      include: { prestataire: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.coursReservation.findMany({
      where: { logementId: { in: logementIds } },
      include: { prestataire: { select: { name: true, categories: true } }, avis: true },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
  ]);

  const today = dateStr();
  const pendingRefs = reservations
    .filter((r) => r.statut === "PENDING" && r.paymentRef)
    .map((r) => r.paymentRef as string);
  const pendingPayments = pendingRefs.length
    ? await db.payment.findMany({ where: { reference: { in: pendingRefs }, status: "PENDING" }, select: { reference: true, checkoutUrl: true } })
    : [];
  const checkoutByRef = new Map(pendingPayments.map((p) => [p.reference, p.checkoutUrl]));

  return jsonOk({
    prestataires: prestataires.map((p) => ({
      id: p.id,
      name: p.name,
      photo: p.photo,
      categories: JSON.parse(p.categories) as string[],
      pricePerHour: p.pricePerHour,
      bio: p.bio,
      rating: p.rating,
      ratingCount: p.ratingCount,
      disponibilites: parseDisponibilites(p.disponibilites),
      avis: p.avis.map((a) => ({
        rating: a.rating,
        comment: a.comment,
        authorName: a.authorName,
        logementName: a.logementName,
        createdAt: a.createdAt.toISOString(),
      })),
    })),
    packs: packs.map((k) => ({
      id: k.id,
      prestataireId: k.prestataireId,
      prestataireName: k.prestataire.name,
      sessions: k.sessions,
      used: k.used,
      remaining: Math.max(0, k.sessions - k.used),
      price: k.price,
      paymentRef: k.paymentRef,
    })),
    reservations: reservations.map((r) => ({
      id: r.id,
      prestataireId: r.prestataireId,
      prestataireName: r.prestataire.name,
      date: r.date,
      startMin: r.startMin,
      endMin: r.endMin,
      statut: r.statut,
      qrCode: r.qrCode,
      reviewed: Boolean(r.avis),
      isFuture: r.date > today || (r.date === today && r.endMin > new Date().getUTCHours() * 60 + new Date().getUTCMinutes()),
      checkoutUrl: r.statut === "PENDING" && r.paymentRef ? checkoutByRef.get(r.paymentRef) ?? null : null,
    })),
  });
}
