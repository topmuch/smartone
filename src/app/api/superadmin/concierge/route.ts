import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { CONCIERGE_STATUS_LABELS } from "@/lib/constants";

/** GET /api/superadmin/concierge?statut=... — back-office conciergerie : toutes les demandes. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const statut = new URL(request.url).searchParams.get("statut");
  const demandes = await db.conciergerieDemande.findMany({
    where: statut ? { statut } : {},
    include: {
      logement: { select: { name: true } },
      author: { select: { name: true, phone: true } },
      messages: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return jsonOk({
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
      logementName: d.logement.name,
      authorName: d.author.name,
      authorPhone: d.author.phone,
      messages: d.messages.map((m) => ({
        id: m.id,
        senderRole: m.senderRole,
        senderName: m.senderName,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    })),
  });
}

/**
 * PATCH /api/superadmin/concierge — back-office :
 * action "start" (EN_COURS), "quote" (prixPropose → DEVIS_PROPOSE),
 * "complete" (TERMINEE), "message" (content), "cancel" (ANNULEE).
 */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { id?: string; action?: string; prixPropose?: number; content?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id || !body.action) return jsonError("Demande ou action manquante.");

  const demande = await db.conciergerieDemande.findUnique({ where: { id: body.id } });
  if (!demande) return jsonError("Demande introuvable.", 404);
  const demandeId: string = demande.id;

  async function addMessage(content: string) {
    await db.conciergerieMessage.create({
      data: { demandeId, senderRole: "CONCIERGE", senderName: "Concierge SmartOne", content },
    });
  }

  switch (body.action) {
    case "start": {
      if (demande.statut === "ANNULEE" || demande.statut === "TERMINEE") return jsonError("Demande clôturée.");
      await db.conciergerieDemande.update({ where: { id: demande.id }, data: { statut: "EN_COURS" } });
      await addMessage("Votre demande est prise en charge par notre conciergerie. Nous revenons vers vous très vite.");
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(demande.logementId),
        title: "Conciergerie : demande en cours",
        body: `Votre demande est en cours de traitement par le concierge.`,
        type: "CONCIERGERIE",
      });
      return jsonOk({ ok: true, statut: "EN_COURS" });
    }
    case "quote": {
      const prix = Math.max(500, Math.round(Number(body.prixPropose) || 0));
      if (prix < 500) return jsonError("Proposez un devis valide (minimum 500 FCFA).");
      await db.conciergerieDemande.update({
        where: { id: demande.id },
        data: { statut: "DEVIS_PROPOSE", prixPropose: prix, devisValide: false },
      });
      await addMessage(`Voici notre devis : ${prix.toLocaleString("fr-FR")} FCFA. Validez et payez dans l'application pour que nous exécutions votre demande.`);
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(demande.logementId),
        title: "Conciergerie : devis reçu",
        body: `Devis de ${prix.toLocaleString("fr-FR")} FCFA proposé pour votre demande. Validez et payez via Wave ou Orange Money pour lancer l'exécution.`,
        type: "CONCIERGERIE",
      });
      return jsonOk({ ok: true, statut: "DEVIS_PROPOSE", prixPropose: prix });
    }
    case "complete": {
      if (!demande.paye) return jsonError("La demande doit être payée avant d'être marquée terminée.");
      await db.conciergerieDemande.update({ where: { id: demande.id }, data: { statut: "TERMINEE" } });
      await addMessage("Votre demande est terminée. Merci pour votre confiance !");
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(demande.logementId),
        title: "Conciergerie : demande terminée",
        body: "Votre demande est terminée — n’hésitez pas à en soumettre une nouvelle.",
        type: "CONCIERGERIE",
      });
      return jsonOk({ ok: true, statut: "TERMINEE" });
    }
    case "message": {
      const content = body.content?.trim();
      if (!content || content.length > 1500) return jsonError("Message vide ou trop long.");
      await addMessage(content);
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(demande.logementId),
        title: "Concierge : nouveau message",
        body: content.slice(0, 120),
        type: "CONCIERGERIE",
      });
      return jsonOk({ ok: true });
    }
    case "cancel": {
      await db.conciergerieDemande.update({ where: { id: demande.id }, data: { statut: "ANNULEE" } });
      await addMessage("Cette demande a été annulée par le concierge." + (demande.paye ? " Remboursement à traiter par le syndic." : ""));
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(demande.logementId),
        title: "Conciergerie : demande annulée",
        body: "Votre demande a été annulée par le concierge.",
        type: "CONCIERGERIE",
      });
      return jsonOk({ ok: true, statut: "ANNULEE" });
    }
    default:
      return jsonError("Action inconnue.");
  }
}
