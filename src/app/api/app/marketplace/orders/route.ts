import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { createCommande } from "@/lib/marketplace";

/**
 * POST /api/app/marketplace/orders — créer une commande réelle :
 * Wave / Orange Money (session opérateur → checkoutUrl) ou CASH (payée à la livraison).
 * Body : { boutiqueId, items: [{produitId, qty}], moyen, deliveryNote? }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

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
