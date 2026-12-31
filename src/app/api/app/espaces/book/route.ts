import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { createReservationWithRules } from "@/lib/booking";
import { requireResidentModule } from "@/core/modules";

/** POST /api/app/espaces/book — réserver un créneau (ou rejoindre la liste d'attente si complet).
 *  La logique métier complète (pénalité 48h, max 2 actives, capacité, liste d'attente) est
 *  centralisée dans src/lib/booking.ts — partagée avec l'assistant IA. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "espaces");
  if (moduleError) return moduleError;

  let body: { espaceId?: string; date?: string; startMin?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.espaceId || !body.date || body.startMin === undefined) {
    return jsonError("Espace, date et créneau requis.");
  }

  const outcome = await createReservationWithRules(user.id, body.espaceId, body.date, Number(body.startMin));
  if (!outcome.ok) {
    return jsonError(outcome.error, outcome.status ?? 400);
  }

  return jsonOk({ ok: true, statut: outcome.statut, reservationId: outcome.reservationId }, 201);
}
