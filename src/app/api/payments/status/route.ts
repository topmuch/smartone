import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { fulfillPayment } from "@/lib/payment-fulfillment";

/**
 * GET /api/payments/status?ref=<paymentId> — polling côté client après retour opérateur.
 * Tente la vérification + exécution (idempotent) puis renvoie le statut réel.
 */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const ref = new URL(request.url).searchParams.get("ref");
  if (!ref) return jsonError("Référence de paiement manquante.");

  const payment = await db.payment.findUnique({ where: { id: ref } });
  if (!payment) return jsonError("Paiement introuvable.", 404);

  // Le résident ne peut sonder que ses propres paiements (ou le syndic)
  if (user.role === "RESIDENT") {
    const allowed = await paymentBelongsToUser(payment, user.id);
    if (!allowed) return jsonError("Accès refusé.", 403);
  }

  try {
    const outcome = await fulfillPayment(ref);
    return jsonOk({ status: outcome.status === "CASH" ? "PAID" : outcome.status, redirect: outcome.redirect ?? null });
  } catch (err) {
    console.error("[payments] status:", err);
    return jsonOk({ status: "PENDING", redirect: null });
  }
}

async function paymentBelongsToUser(
  payment: { factureId: string | null; demandeId: string | null; coursAuthorId: string | null; coursLogementId: string | null; commandeId: string | null },
  userId: string
): Promise<boolean> {
  if (payment.coursAuthorId === userId) return true;
  if (payment.commandeId) {
    const c = await db.commande.findUnique({ where: { id: payment.commandeId }, select: { userId: true } });
    if (c && c.userId === userId) return true;
  }
  if (payment.factureId) {
    const f = await db.facture.findUnique({ where: { id: payment.factureId }, select: { logementId: true } });
    if (f) {
      const member = await db.logementMember.findFirst({ where: { logementId: f.logementId, userId } });
      if (member) return true;
    }
  }
  if (payment.demandeId) {
    const d = await db.conciergerieDemande.findUnique({ where: { id: payment.demandeId }, select: { authorId: true } });
    if (d && d.authorId === userId) return true;
  }
  return false;
}
