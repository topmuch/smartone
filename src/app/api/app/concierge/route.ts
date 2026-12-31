import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { CONCIERGE_CATEGORIES } from "@/lib/constants";
import { notifyUsers, staffUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

async function premiumResidenceIdOf(user: { id: string }): Promise<{ residenceId: string; plan: string } | null> {
  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return null;
  const residence = memberships[0]?.logement.residence;
  if (!residence) return null;
  const subscription = await db.subscription.findUnique({ where: { residenceId: residence.id } });
  const active = subscription && subscription.status === "ACTIVE" && ["PREMIUM", "TRIAL"].includes(subscription.plan);
  if (!active) return null;
  return { residenceId: residence.id, plan: subscription.plan };
}

/** GET /api/app/concierge — mes demandes conciergerie. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "conciergerie");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const residenceId = memberships[0]?.logement.residenceId;
  const subscription = residenceId ? await db.subscription.findUnique({ where: { residenceId } }) : null;
  const premium = Boolean(subscription && subscription.status === "ACTIVE" && ["PREMIUM", "TRIAL"].includes(subscription.plan));

  const demandes = await db.conciergerieDemande.findMany({
    where: { logementId: { in: logementIds } },
    include: { messages: { orderBy: { createdAt: "asc" } } },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });

  return jsonOk({
    premium,
    plan: subscription?.plan ?? null,
    demandes: demandes.map((d) => ({
      id: d.id,
      category: d.category,
      description: d.description,
      statut: d.statut,
      prixPropose: d.prixPropose,
      devisValide: d.devisValide,
      paye: d.paye,
      paymentRef: d.paymentRef,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
      messageCount: d.messages.length,
      lastMessage: d.messages.at(-1)
        ? { content: d.messages.at(-1)!.content, senderRole: d.messages.at(-1)!.senderRole, createdAt: d.messages.at(-1)!.createdAt.toISOString() }
        : null,
    })),
  });
}

/** POST /api/app/concierge — nouvelle demande (résidences Premium / essai). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "conciergerie");
  if (moduleError) return moduleError;

  let body: { category?: string; description?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const description = body.description?.trim();
  if (!description || description.length < 5) return jsonError("Décrivez votre demande (5 caractères minimum).");
  if (description.length > 2000) return jsonError("Description trop longue (2000 caractères max).");
  const category = body.category?.trim();
  if (category && !(Object.values(CONCIERGE_CATEGORIES) as string[]).includes(category)) return jsonError("Catégorie invalide.");

  const premium = await premiumResidenceIdOf(user);
  if (!premium) {
    return jsonError("La conciergerie est un service Premium. Contactez votre syndic ou le super-administrateur pour activer l'abonnement Premium.", 403);
  }

  const membership = await resolveResidentMemberships(user.id);
  const logement =
    membership.find((m) => m.logement.residenceId === premium.residenceId)?.logement ?? membership[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  const demande = await db.conciergerieDemande.create({
    data: {
      residenceId: premium.residenceId,
      logementId: logement.id,
      authorId: user.id,
      category: category || null,
      description,
    },
  });

  // Notification au back-office (superadmins) + syndic pour information
  const superadmins = await db.user.findMany({ where: { role: "SUPERADMIN" }, select: { id: true } });
  await notifyUsers({
    userIds: superadmins.map((s) => s.id),
    title: "Nouvelle demande conciergerie",
    body: `${logement.name} (${logement.residence.name}) : « ${description.slice(0, 120)}${description.length > 120 ? "…" : ""} »`,
    type: "CONCIERGERIE",
  });
  await notifyUsers({
    userIds: await staffUserIdsOfResidence(premium.residenceId),
    title: "Demande conciergerie reçue",
    body: `${logement.name} a soumis une demande au service conciergerie.`,
    type: "CONCIERGERIE",
  });

  return jsonOk({ ok: true, id: demande.id }, 201);
}
