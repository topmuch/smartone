import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

/** POST /api/push/unsubscribe — retire l'abonnement Web Push du navigateur. */
export async function POST(request: Request) {
  const { error } = await requireApiUser([]);
  if (error) return error;

  let body: { endpoint?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.endpoint) return jsonError("Endpoint manquant.");
  await db.pushSubscription.deleteMany({ where: { endpoint: body.endpoint } });
  return jsonOk({ ok: true });
}
