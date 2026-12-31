import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers } from "@/lib/notify";
import { createCheckout, generatePaymentRef, isMobilePaymentConfigured } from "@/lib/payments";
import { requireResidentModule } from "@/core/modules";

async function getAuthorizedDemande(id: string, userId: string) {
  const memberships = await resolveResidentMemberships(userId);
  const logementIds = memberships.map((m) => m.logementId);
  const demande = await db.conciergerieDemande.findUnique({
    where: { id },
    include: { logement: { include: { residence: true } } },
  });
  if (!demande || !logementIds.includes(demande.logementId)) return null;
  return demande;
}

/** GET /api/app/concierge/[id] — détail + chat de la demande. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "conciergerie");
  if (moduleError) return moduleError;
  const { id } = await params;

  const demande = await getAuthorizedDemande(id, user.id);
  if (!demande) return jsonError("Demande introuvable.", 404);

  const messages = await db.conciergerieMessage.findMany({
    where: { demandeId: id },
    orderBy: { createdAt: "asc" },
  });

  return jsonOk({
    demande: {
      id: demande.id,
      category: demande.category,
      description: demande.description,
      statut: demande.statut,
      prixPropose: demande.prixPropose,
      devisValide: demande.devisValide,
      paye: demande.paye,
      paymentRef: demande.paymentRef,
      createdAt: demande.createdAt.toISOString(),
      logementName: demande.logement.name,
    },
    messages: messages.map((m) => ({
      id: m.id,
      senderRole: m.senderRole,
      senderName: m.senderName,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

/** POST /api/app/concierge/[id]/messages — envoyer un message au concierge. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "conciergerie");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { content?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const content = body.content?.trim();
  if (!content || content.length > 1500) return jsonError("Message vide ou trop long.");

  const demande = await getAuthorizedDemande(id, user.id);
  if (!demande) return jsonError("Demande introuvable.", 404);
  if (["TERMINEE", "ANNULEE"].includes(demande.statut)) return jsonError("Cette demande est clôturée.");

  const message = await db.conciergerieMessage.create({
    data: { demandeId: id, senderRole: "RESIDENT", senderName: user.name, content },
  });

  const superadmins = await db.user.findMany({ where: { role: "SUPERADMIN" }, select: { id: true } });
  await notifyUsers({
    userIds: superadmins.map((s) => s.id),
    title: "Nouveau message conciergerie",
    body: `${demande.logement.name} : « ${content.slice(0, 100)}${content.length > 100 ? "…" : ""} »`,
    type: "CONCIERGERIE",
  });

  return jsonOk({ ok: true, id: message.id }, 201);
}

/**
 * PATCH /api/app/concierge/[id] — résident :
 *  action "payDevis" : valide le devis + initie le paiement RÉEL Wave/OM → callback → VALIDEE
 *  action "cancel"   : annule (si pas encore payée)
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "conciergerie");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { action?: string; moyen?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const demande = await getAuthorizedDemande(id, user.id);
  if (!demande) return jsonError("Demande introuvable.", 404);

  if (body.action === "payDevis") {
    if (demande.statut !== "DEVIS_PROPOSE" || demande.prixPropose == null) {
      return jsonError("Aucun devis à valider pour le moment.");
    }
    const moyen = body.moyen === "OM" ? "OM" : "WAVE";
    if (!isMobilePaymentConfigured(moyen)) {
      return jsonError(
        moyen === "WAVE"
          ? "Wave n'est pas configuré sur le serveur : la clé marchande WAVE_API_KEY est requise pour encaisser réellement."
          : "Orange Money n'est pas configuré sur le serveur : OM_CLIENT_ID, OM_CLIENT_SECRET et OM_MERCHANT_KEY sont requis.",
        503
      );
    }
    const origin = new URL(request.url).origin;
    const reference = generatePaymentRef(moyen);
    const checkout = await createCheckout(moyen, {
      montantXof: demande.prixPropose,
      clientReference: reference,
      successUrl: `${origin}/api/payments/callback?ref=${reference}`,
      errorUrl: `${origin}/app/concierge?payment=FAILED`,
    });
    await db.payment.create({
      data: {
        demandeId: demande.id,
        moyen,
        reference,
        status: "PENDING",
        provider: checkout.provider,
        providerSessionId: checkout.providerSessionId,
        payToken: checkout.payToken ?? null,
        checkoutUrl: checkout.checkoutUrl,
        montant: demande.prixPropose,
        payePar: user.name,
        intent: "CONCIERGERIE",
      },
    });
    return jsonOk({ ok: true, paymentRef: reference, checkoutUrl: checkout.checkoutUrl });
  }

  if (body.action === "cancel") {
    if (demande.paye) return jsonError("Demande déjà payée — contactez le concierge.");
    await db.conciergerieDemande.update({ where: { id }, data: { statut: "ANNULEE" } });
    return jsonOk({ ok: true, statut: "ANNULEE" });
  }

  return jsonError("Action inconnue (payDevis ou cancel attendues).");
}
