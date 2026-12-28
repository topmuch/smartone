import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

/** POST /api/push/subscribe — enregistre l'abonnement Web Push (VAPID) du navigateur. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  let body: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const endpoint = body.endpoint;
  const p256dh = body.keys?.p256dh;
  const auth = body.keys?.auth;
  if (!endpoint || !p256dh || !auth) return jsonError("Abonnement push incomplet.");

  await db.pushSubscription.upsert({
    where: { endpoint },
    create: { userId: user.id, endpoint, p256dh, auth },
    update: { userId: user.id, p256dh, auth },
  });
  return jsonOk({ ok: true }, 201);
}
