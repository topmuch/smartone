import { db } from "@/lib/db";
import { verifyCheckout } from "@/lib/payments";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { FACTURE_TYPE_LABELS, COMMANDE_STATUT_LABELS } from "@/lib/constants";
import { decrementStock } from "@/lib/marketplace";

/**
 * Vérifie le statut réel d'un paiement auprès de l'opérateur (serveur → serveur)
 * puis exécute l'action métier correspondante de manière idempotente.
 * Appelé par le callback opérateur et par le polling de statut côté client.
 */

export type FulfillmentOutcome = {
  paymentId: string;
  status: "PENDING" | "PAID" | "FAILED" | "CASH";
  intent?: string;
  redirect?: string;
};

function redirectFor(intent: string | null, status: string, ref: string): string {
  const base = intent === "CONCIERGERIE" ? "/app/concierge" : intent === "COURS_PACK" || intent === "COURS_RESERVATION" ? "/app/lessons" : intent === "MARKETPLACE" ? "/app/marketplace" : "/app/invoices";
  return `${base}?payment=${status}&ref=${encodeURIComponent(ref)}`;
}

/** Tente la vérification + exécution. Idempotent : un paiement déjà PAID n'est jamais réexécuté. */
export async function fulfillPayment(paymentId: string): Promise<FulfillmentOutcome> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: {
      facture: { include: { logement: true } },
      demande: { include: { logement: true } },
      commande: { include: { boutique: { select: { name: true } }, logement: { select: { name: true } }, lignes: true } },
    },
  });
  if (!payment) throw new Error("Paiement introuvable.");

  if (payment.moyen === "CASH" || payment.status === "PAID") {
    return {
      paymentId: payment.id,
      status: payment.moyen === "CASH" ? "CASH" : "PAID",
      intent: payment.intent,
      redirect: redirectFor(payment.intent, "PAID", payment.reference),
    };
  }

  if (!payment.providerSessionId) {
    return { paymentId: payment.id, status: "PENDING", intent: payment.intent, redirect: redirectFor(payment.intent, "PENDING", payment.reference) };
  }

  const moyen = payment.moyen === "OM" ? "OM" : "WAVE";
  const verification = await verifyCheckout(moyen, payment.providerSessionId, payment.payToken);

  if (verification.status === "PENDING") {
    return { paymentId: payment.id, status: "PENDING", intent: payment.intent, redirect: redirectFor(payment.intent, "PENDING", payment.reference) };
  }

  if (verification.status === "FAILED") {
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    if (payment.intent === "COURS_RESERVATION") {
      await db.coursReservation.updateMany({
        where: { id: { not: "" }, statut: "PENDING", paymentRef: payment.reference },
        data: { statut: "CANCELLED" },
      });
    }
    return { paymentId: payment.id, status: "FAILED", intent: payment.intent, redirect: redirectFor(payment.intent, "FAILED", payment.reference) };
  }

  // Paiement confirmé par l'opérateur → exécution de l'intent
  await db.payment.update({ where: { id: payment.id }, data: { status: "PAID", paidAt: new Date() } });

  switch (payment.intent) {
    case "FACTURE": {
      const facture = payment.facture;
      if (facture && facture.statut !== "PAID") {
        await db.facture.update({ where: { id: facture.id }, data: { statut: "PAID" } });
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(facture.logementId),
          title: "Paiement confirmé",
          body: `Facture ${FACTURE_TYPE_LABELS[facture.type] ?? facture.type} (${facture.mois}) payée : ${facture.montant.toLocaleString("fr-FR")} FCFA via ${moyen === "WAVE" ? "Wave" : "Orange Money"}. Réf : ${payment.reference}.`,
          type: "FACTURE",
        });
        const managers = await db.user.findMany({ where: { residenceId: facture.residenceId, role: "MANAGER" }, select: { id: true } });
        await notifyUsers({
          userIds: managers.map((u) => u.id),
          title: "Encaissement reçu",
          body: `${facture.logement.name} a payé ${facture.montant.toLocaleString("fr-FR")} FCFA (${FACTURE_TYPE_LABELS[facture.type] ?? facture.type}, ${facture.mois}) via ${moyen === "WAVE" ? "Wave" : "Orange Money"}.`,
          type: "FACTURE",
        });
      }
      break;
    }
    case "CONCIERGERIE": {
      const demande = payment.demande;
      if (demande && !demande.paye) {
        await db.conciergerieDemande.update({
          where: { id: demande.id },
          data: { statut: "VALIDEE", devisValide: true, paye: true, paymentRef: payment.reference },
        });
        await db.conciergerieMessage.create({
          data: {
            demandeId: demande.id,
            senderRole: "RESIDENT",
            senderName: payment.payePar ?? "Résident",
            content: `Devis de ${payment.montant.toLocaleString("fr-FR")} FCFA validé et payé via ${moyen === "WAVE" ? "Wave" : "Orange Money"} (réf : ${payment.reference}).`,
          },
        });
        const superadmins = await db.user.findMany({ where: { role: "SUPERADMIN" }, select: { id: true } });
        await notifyUsers({
          userIds: superadmins.map((s) => s.id),
          title: "Devis validé et payé",
          body: `${demande.logement.name} a payé ${payment.montant.toLocaleString("fr-FR")} FCFA — exécutez la demande.`,
          type: "CONCIERGERIE",
        });
      }
      break;
    }
    case "COURS_PACK": {
      const existing = await db.coursPack.findFirst({ where: { paymentRef: payment.reference } });
      if (!existing && payment.coursPrestataireId && payment.coursLogementId) {
        const prestataire = await db.coursPrestataire.findUnique({ where: { id: payment.coursPrestataireId }, select: { name: true } });
        await db.coursPack.create({
          data: {
            logementId: payment.coursLogementId,
            prestataireId: payment.coursPrestataireId,
            sessions: 10,
            used: 0,
            price: payment.montant,
            paymentRef: payment.reference,
          },
        });
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(payment.coursLogementId),
          title: "Pack 10 cours activé",
          body: `Pack de 10 cours avec ${prestataire?.name ?? "le prestataire"} acheté : ${payment.montant.toLocaleString("fr-FR")} FCFA via ${moyen === "WAVE" ? "Wave" : "Orange Money"}. Réf : ${payment.reference}.`,
          type: "LESSON",
        });
      }
      break;
    }
    case "COURS_RESERVATION": {
      const reservation = await db.coursReservation.findFirst({
        where: { paymentRef: payment.reference, statut: "PENDING" },
        include: { prestataire: { select: { name: true } } },
      });
      if (reservation) {
        await db.coursReservation.update({ where: { id: reservation.id }, data: { statut: "CONFIRMED" } });
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(reservation.logementId),
          title: `Cours confirmé : ${reservation.prestataire.name}`,
          body: `Réservation confirmée le ${reservation.date}. Paiement ${moyen === "WAVE" ? "Wave" : "Orange Money"} reçu (${payment.reference}). Le QR d'accès visiteur du prof est dans Mes cours.`,
          type: "LESSON",
        });
      }
      break;
    }
    case "MARKETPLACE": {
      const commande = payment.commande;
      if (commande && commande.statut === "A_CONFIRMER") {
        await db.commande.update({
          where: { id: commande.id },
          data: { statut: "PAYEE", paymentRef: payment.reference, paidAt: new Date() },
        });
        await decrementStock(commande.id);
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(commande.logementId),
          title: "Commande payée",
          body: `${commande.boutique.name} : ${commande.total.toLocaleString("fr-FR")} FCFA payés via ${moyen === "WAVE" ? "Wave" : "Orange Money"} (réf ${payment.reference}). Le QR livreur est prêt dans l'onglet Marketplace.`,
          type: "MARKETPLACE",
          push: true,
        });
        await notifyUsers({
          userIds: await staffUserIdsOfResidence(commande.residenceId),
          title: `Commande payée : ${commande.logement.name}`,
          body: `${commande.boutique.name} — ${commande.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ")} (${commande.total.toLocaleString("fr-FR")} FCFA, commission ${commande.commission.toLocaleString("fr-FR")} FCFA) pour ${commande.logement.name}. QR livreur : ${commande.deliveryQrToken}. Statut : ${COMMANDE_STATUT_LABELS.PAYEE}.`,
          type: "MARKETPLACE",
          push: true,
        });
      }
      break;
    }
  }

  return { paymentId: payment.id, status: "PAID", intent: payment.intent, redirect: redirectFor(payment.intent, "PAID", payment.reference) };
}
