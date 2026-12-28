import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

/** GET /api/push/public-key — clé publique VAPID pour l'abonnement push côté client. */
export async function GET() {
  const { error } = await requireApiUser([]);
  if (error) return error;
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return jsonError("Push non configuré (VAPID_PUBLIC_KEY absent).", 503);
  return jsonOk({ publicKey: key });
}
