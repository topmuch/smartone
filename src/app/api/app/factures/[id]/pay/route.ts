import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { createCheckout, generatePaymentRef, isMobilePaymentConfigured } from "@/lib/payments";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/factures/[id]/pay — initie un paiement mobile RÉEL (Wave Checkout API ou
 * Orange Money Web Payment). Crée le paiement en PENDING et renvoie l'URL opérateur à ouvrir.
 * La confirmation arrive via /api/payments/callback (vérification serveur → serveur).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "factures");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { moyen?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const moyen = body.moyen?.trim();
  if (moyen !== "WAVE" && moyen !== "OM") return jsonError("Moyen de paiement invalide (WAVE ou OM).");

  if (!isMobilePaymentConfigured(moyen)) {
    return jsonError(
      moyen === "WAVE"
        ? "Wave n'est pas configuré sur le serveur : la clé marchande WAVE_API_KEY est requise pour encaisser réellement."
        : "Orange Money n'est pas configuré sur le serveur : OM_CLIENT_ID, OM_CLIENT_SECRET et OM_MERCHANT_KEY sont requis.",
      503
    );
  }

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const facture = await db.facture.findUnique({ where: { id }, include: { logement: true } });
  if (!facture || !logementIds.includes(facture.logementId)) return jsonError("Facture introuvable.", 404);
  if (facture.statut === "PAID") return jsonError("Facture déjà payée.");

  const origin = new URL(request.url).origin;
  const reference = generatePaymentRef(moyen);

  // Session opérateur réelle
  const checkout = await createCheckout(moyen, {
    montantXof: facture.montant,
    clientReference: reference,
    successUrl: `${origin}/api/payments/callback?ref=${reference}`,
    errorUrl: `${origin}/app/invoices?payment=FAILED`,
  });

  // Le paiement n'est créé qu'après succès de la session opérateur — reference = clé de callback
  await db.payment.create({
    data: {
      factureId: facture.id,
      moyen,
      reference,
      status: "PENDING",
      provider: checkout.provider,
      providerSessionId: checkout.providerSessionId,
      payToken: checkout.payToken ?? null,
      checkoutUrl: checkout.checkoutUrl,
      montant: facture.montant,
      payePar: user.name,
      intent: "FACTURE",
    },
  });

  return jsonOk({ ok: true, paymentRef: reference, checkoutUrl: checkout.checkoutUrl, montant: facture.montant });
}
