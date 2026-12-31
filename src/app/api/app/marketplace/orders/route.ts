import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { createCommande } from "@/lib/marketplace";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/marketplace/orders — créer une commande réelle :
 * Wave / Orange Money (session opérateur → checkoutUrl) ou CASH (payée à la livraison).
 * Body : { boutiqueId, items: [{produitId, qty}], moyen, deliveryNote? }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;

  let body: {
    boutiqueId?: string;
    items?: { produitId: string; qty: number }[];
    moyen?: string;
    deliveryNote?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  if (!body.boutiqueId || !Array.isArray(body.items) || body.items.length === 0) {
    return jsonError("Boutique et panier requis.");
  }
  const moyen = body.moyen === "WAVE" ? "WAVE" : body.moyen === "OM" ? "OM" : "CASH";

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const origin = new URL(request.url).origin;

  const result = await createCommande({
    userId: user.id,
    userName: user.name,
    logementId: membership.logementId,
    residenceId: membership.logement.residenceId,
    boutiqueId: body.boutiqueId,
    items: body.items,
    deliveryNote: body.deliveryNote?.trim(),
    moyen,
    origin,
  });

  if (!result.ok) return jsonError(result.error, result.status ?? 400);

  return jsonOk(
    {
      ok: true,
      commandeId: result.commandeId,
      statut: result.statut,
      total: result.total,
      commission: result.commission,
      reference: result.reference,
      checkoutUrl: result.checkoutUrl ?? null,
      paymentId: result.paymentId ?? null,
    },
    201
  );
}

/**
 * PATCH /api/app/marketplace/orders — actions sur MA commande :
 *  - { id, action: "pay", moyen }   → paiement d'une commande récurrente A_CONFIRMER (nouvelle session opérateur)
 *  - { id, action: "delivered" }    → je confirme la réception (EN_LIVRAISON → LIVREE)
 *  - { id, action: "cancel" }       → annule une commande pas encore en livraison
 */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;

  let body: { id?: string; action?: string; moyen?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id || !body.action) return jsonError("Commande et action requises.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const commande = await db.commande.findUnique({
    where: { id: body.id },
    include: { boutique: { select: { name: true } }, lignes: true },
  });
  if (!commande || !logementIds.includes(commande.logementId)) return jsonError("Commande introuvable.", 404);

  if (body.action === "pay") {
    if (commande.statut !== "A_CONFIRMER") return jsonError(`Cette commande n'est plus à confirmer (statut actuel : ${commande.statut}).`, 400);
    const moyen = body.moyen === "WAVE" ? "WAVE" : body.moyen === "OM" ? "OM" : "CASH";
    const origin = new URL(request.url).origin;

    if (moyen === "CASH") {
      const reference = `PAY-CASH-${Date.now().toString(36).toUpperCase()}`;
      await db.payment.create({
        data: { moyen: "CASH", reference, status: "PAID", montant: commande.total, intent: "MARKETPLACE", commandeId: commande.id, payePar: user.name, paidAt: new Date() },
      });
      await db.commande.update({ where: { id: commande.id }, data: { statut: "PAYEE", paymentRef: reference, paidAt: new Date() } });
      for (const l of commande.lignes) {
        if (!l.produitId) continue;
        await db.produit.updateMany({ where: { id: l.produitId, stock: { not: null } }, data: { stock: { decrement: l.qty } } });
      }
      await notifyUsers({
        userIds: await staffUserIdsOfResidence(commande.residenceId),
        title: `Commande payée : ${commande.boutique.name}`,
        body: `${commande.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ")} — ${commande.total.toLocaleString("fr-FR")} FCFA (espèces à la livraison). QR livreur : ${commande.deliveryQrToken}.`,
        type: "MARKETPLACE",
        push: true,
      });
      return jsonOk({ ok: true, statut: "PAYEE" });
    }

    // Paiement mobile : réutilise la session existante si présente, sinon crée un Payment
    const existing = commande.paymentRef
      ? await db.payment.findFirst({ where: { reference: commande.paymentRef, status: "PENDING" } })
      : null;
    if (existing?.checkoutUrl) {
      return jsonOk({ ok: true, statut: "A_CONFIRMER", checkoutUrl: existing.checkoutUrl, paymentId: existing.id });
    }

    const { createCheckout, generatePaymentRef, isMobilePaymentConfigured } = await import("@/lib/payments");
    if (!isMobilePaymentConfigured(moyen)) {
      return jsonError(
        moyen === "WAVE"
          ? "Wave n'est pas configuré sur ce serveur (WAVE_API_KEY manquant). Choisissez le paiement en espèces à la livraison."
          : "Orange Money n'est pas configuré sur ce serveur. Choisissez le paiement en espèces à la livraison.",
        503
      );
    }
    const reference = generatePaymentRef(moyen);
    const payment = await db.payment.create({
      data: { moyen, reference, montant: commande.total, intent: "MARKETPLACE", commandeId: commande.id, payePar: user.name, status: "PENDING" },
    });
    try {
      const checkout = await createCheckout(moyen, {
        montantXof: commande.total,
        clientReference: reference,
        successUrl: `${origin}/api/payments/callback?ref=${payment.id}`,
        errorUrl: `${origin}/app/marketplace?payment=FAILED&ref=${payment.id}`,
      });
      await db.payment.update({
        where: { id: payment.id },
        data: { provider: checkout.provider, providerSessionId: checkout.providerSessionId, checkoutUrl: checkout.checkoutUrl, payToken: checkout.payToken ?? null },
      });
      return jsonOk({ ok: true, statut: "A_CONFIRMER", checkoutUrl: checkout.checkoutUrl, paymentId: payment.id });
    } catch (err) {
      await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } }).catch(() => undefined);
      return jsonError(err instanceof Error ? err.message : "Erreur opérateur de paiement.", 503);
    }
  }

  if (body.action === "delivered") {
    if (!["EN_LIVRAISON", "PRETE", "PAYEE"].includes(commande.statut)) {
      return jsonError("Seule une commande payée ou en livraison peut être confirmée reçue.", 400);
    }
    await db.commande.update({ where: { id: commande.id }, data: { statut: "LIVREE", deliveredAt: new Date() } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(commande.logementId),
      title: "Commande livrée",
      body: `${commande.boutique.name} : livraison confirmée. Merci !`,
      type: "MARKETPLACE",
    });
    return jsonOk({ ok: true, statut: "LIVREE" });
  }

  if (body.action === "cancel") {
    if (!["A_CONFIRMER", "PAYEE", "EN_PREPARATION"].includes(commande.statut)) {
      return jsonError("Cette commande est déjà en livraison ou livrée — contactez le syndic.", 400);
    }
    await db.commande.update({ where: { id: commande.id }, data: { statut: "ANNULEE" } });
    await notifyUsers({
      userIds: await staffUserIdsOfResidence(commande.residenceId),
      title: "Commande annulée",
      body: `${commande.boutique.name} : la commande de ${commande.total.toLocaleString("fr-FR")} FCFA a été annulée par le résident.`,
      type: "MARKETPLACE",
    });
    return jsonOk({ ok: true, statut: "ANNULEE" });
  }

  return jsonError("Action inconnue. Actions valides : pay, delivered, cancel.");
}
