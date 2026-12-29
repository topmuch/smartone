import { db } from "@/lib/db";
import { jsonError } from "@/lib/api";
import { createCheckout, generatePaymentRef, isMobilePaymentConfigured } from "@/lib/payments";
import { generateCommandeCode } from "@/lib/qr";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { COMMANDE_STATUT_LABELS } from "@/lib/constants";

/**
 * Module 10 — Marketplace résidence : création de commandes réelles avec paiement
 * Wave / Orange Money (session opérateur) ou CASH, commission résidence calculée,
 * QR livreur auto-généré. Partagé entre l'API résident et le planificateur récurrent.
 */

export type RecurrentItem = { produitId?: string | null; name: string; price: number; qty: number };

export type CommandeCreation =
  | {
      ok: true;
      commandeId: string;
      reference: string;
      statut: string;
      total: number;
      commission: number;
      checkoutUrl?: string;
      paymentId?: string;
    }
  | { ok: false; error: string; status?: number };

const COMMISSION_MIN = 0.05;
const COMMISSION_MAX = 0.10;

export async function createCommande(params: {
  userId: string;
  userName: string;
  logementId: string;
  residenceId: string;
  boutiqueId: string;
  items: { produitId?: string | null; qty: number }[];
  deliveryNote?: string;
  moyen: "WAVE" | "OM" | "CASH";
  origin: string;
  recurrentId?: string;
  /** items enrichis (commandes récurrentes : on utilisera les produits stockés) */
  prebuiltItems?: RecurrentItem[];
}): Promise<CommandeCreation> {
  const boutique = await db.boutique.findUnique({ where: { id: params.boutiqueId } });
  if (!boutique || boutique.residenceId !== params.residenceId) {
    return { ok: false, error: "Boutique introuvable dans cette résidence.", status: 404 };
  }
  if (!boutique.active) return { ok: false, error: "Cette boutique est momentanément fermée.", status: 403 };

  const logement = await db.logement.findUnique({ where: { id: params.logementId } });
  if (!logement) return { ok: false, error: "Logement introuvable.", status: 404 };

  // Construit les lignes depuis les produits réels
  let lignes: RecurrentItem[] = [];
  if (params.prebuiltItems && params.prebuiltItems.length > 0) {
    lignes = params.prebuiltItems;
    for (const item of lignes) {
      if (item.produitId) {
        const produit = await db.produit.findUnique({ where: { id: item.produitId } });
        if (!produit || produit.boutiqueId !== boutique.id) return { ok: false, error: `Produit « ${item.name} » introuvable dans cette boutique.`, status: 400 };
      }
    }
  } else {
    if (!params.items || params.items.length === 0) return { ok: false, error: "Panier vide.", status: 400 };
    for (const item of params.items) {
      if (!item.produitId || !Number.isInteger(item.qty) || item.qty <= 0 || item.qty > 99) {
        return { ok: false, error: "Article invalide dans le panier.", status: 400 };
      }
      const produit = await db.produit.findUnique({ where: { id: item.produitId } });
      if (!produit || produit.boutiqueId !== boutique.id || !produit.active) {
        return { ok: false, error: "Produit introuvable ou indisponible dans cette boutique.", status: 400 };
      }
      if (produit.stock !== null && produit.stock < item.qty) {
        return { ok: false, error: `Stock insuffisant pour « ${produit.name} » (reste ${produit.stock}).`, status: 400 };
      }
      lignes.push({ produitId: produit.id, name: produit.name, price: produit.price, qty: item.qty });
    }
  }

  const total = lignes.reduce((s, l) => s + l.price * l.qty, 0);
  if (total <= 0) return { ok: false, error: "Montant invalide.", status: 400 };

  // Commission résidence bornée 5-10 %
  const rate = Math.min(COMMISSION_MAX, Math.max(COMMISSION_MIN, boutique.commissionRate));
  const commission = Math.round(total * rate);

  const reference = generatePaymentRef(params.moyen);
  const deliveryQrToken = generateCommandeCode();

  // Vérifie la config paiement AVANT de créer quoi que ce soit (aucun paiement simulé)
  if (params.moyen !== "CASH" && !isMobilePaymentConfigured(params.moyen)) {
    return {
      ok: false,
      status: 503,
      error:
        params.moyen === "WAVE"
          ? "Wave n'est pas configuré sur ce serveur (WAVE_API_KEY manquant). Payez en espèces à la livraison ou contactez le syndic."
          : "Orange Money n'est pas configuré sur ce serveur (OM_CLIENT_ID / OM_CLIENT_SECRET / OM_MERCHANT_KEY manquants). Payez en espèces à la livraison ou contactez le syndic.",
    };
  }

  const commande = await db.commande.create({
    data: {
      residenceId: params.residenceId,
      logementId: params.logementId,
      boutiqueId: boutique.id,
      userId: params.userId,
      statut: "A_CONFIRMER",
      total,
      commission,
      deliveryQrToken,
      deliveryNote: params.deliveryNote ?? null,
      recurrentId: params.recurrentId ?? null,
    },
  });

  await db.commandeLigne.createMany({
    data: lignes.map((l) => ({ commandeId: commande.id, produitId: l.produitId ?? null, name: l.name, price: l.price, qty: l.qty })),
  });

  if (params.moyen === "CASH") {
    // Cash à la livraison : commande directement active, paiement tracé côté guérite
    await db.payment.create({
      data: {
        moyen: "CASH",
        reference,
        status: "PAID",
        montant: total,
        intent: "MARKETPLACE",
        commandeId: commande.id,
        payePar: params.userName,
        paidAt: new Date(),
      },
    });
    await db.commande.update({ where: { id: commande.id }, data: { statut: "PAYEE", paymentRef: reference, paidAt: new Date() } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(params.logementId),
      title: "Commande enregistrée",
      body: `${boutique.name} : ${total.toLocaleString("fr-FR")} FCFA à régler en espèces à la livraison. Suivi et QR livreur dans l'onglet Marketplace.`,
      type: "MARKETPLACE",
    });
    await notifyBoutiqueSide(boutique.id, commande.id, logement.name, total, "CASH");
    return { ok: true, commandeId: commande.id, reference, statut: "PAYEE", total, commission };
  }

  // Paiement mobile réel — session opérateur
  const payment = await db.payment.create({
    data: {
      moyen: params.moyen,
      reference,
      montant: total,
      intent: "MARKETPLACE",
      commandeId: commande.id,
      payePar: params.userName,
      status: "PENDING",
    },
  });

  let checkout;
  try {
    checkout = await createCheckout(params.moyen, {
      montantXof: total,
      clientReference: reference,
      successUrl: `${params.origin}/api/payments/callback?ref=${payment.id}`,
      errorUrl: `${params.origin}/app/marketplace?payment=FAILED&ref=${payment.id}`,
      payerPhone: undefined,
    });
  } catch (err) {
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } }).catch(() => undefined);
    return { ok: false, status: 503, error: err instanceof Error ? err.message : "Erreur opérateur de paiement." };
  }

  await db.payment.update({
    where: { id: payment.id },
    data: {
      provider: checkout.provider,
      providerSessionId: checkout.providerSessionId,
      checkoutUrl: checkout.checkoutUrl,
      payToken: checkout.payToken ?? null,
    },
  });

  return { ok: true, commandeId: commande.id, reference, statut: "A_CONFIRMER", total, commission, checkoutUrl: checkout.checkoutUrl, paymentId: payment.id };
}

/** Prépare la commande côté commerce : notification syndic/gardiens après paiement confirmé. */
export async function notifyBoutiqueSide(boutiqueId: string, commandeId: string, logementName: string, total: number, moyen: string) {
  const commande = await db.commande.findUnique({
    where: { id: commandeId },
    include: { lignes: true, boutique: { select: { name: true } } },
  });
  if (!commande) return;
  const itemsText = commande.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ");
  await notifyUsers({
    userIds: await staffUserIdsOfResidence(commande.residenceId),
    title: `Commande ${commande.boutique.name} : ${logementName}`,
    body: `Nouvelle commande payée (${moyen === "CASH" ? "espèces à la livraison" : moyen === "WAVE" ? "Wave" : "Orange Money"}) : ${itemsText} — ${total.toLocaleString("fr-FR")} FCFA pour ${logementName}. QR livreur : ${commande.deliveryQrToken}.`,
    type: "MARKETPLACE",
  });
}

/** Décrémente le stock réel des produits commandés (appelé une fois, au passage PAYEE). */
export async function decrementStock(commandeId: string) {
  const lignes = await db.commandeLigne.findMany({ where: { commandeId, produitId: { not: null } } });
  for (const l of lignes) {
    if (!l.produitId) continue;
    await db.produit.updateMany({
      where: { id: l.produitId, stock: { not: null } },
      data: { stock: { decrement: l.qty } },
    });
  }
}

export function commandeStatutLabel(statut: string): string {
  return COMMANDE_STATUT_LABELS[statut] ?? statut;
}

/** Mini réutilisable pour valider la propriété d'une commande par un résident. */
export async function commandeOfUser(commandeId: string, logementIds: string[]) {
  const commande = await db.commande.findUnique({ where: { id: commandeId } });
  if (!commande || !logementIds.includes(commande.logementId)) return null;
  return commande;
}

export { jsonError };
