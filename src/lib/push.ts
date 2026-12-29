import { sendNotification, setVapidDetails, type RequestOptions } from "web-push";
import { db } from "@/lib/db";

/**
 * Web Push réel (VAPID) — notifications système même app fermée.
 * https://web.dev/notifications/
 *
 * Variables d'environnement :
 *   VAPID_SUBJECT   ex : mailto:contact@smartone.sn
 *   VAPID_PUBLIC_KEY  clé publique générée par `bunx web-push generate-vapid-keys`
 *   VAPID_PRIVATE_KEY
 */

let configured: boolean | null = null;

export function isPushConfigured(): boolean {
  if (configured !== null) return configured;
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) {
    configured = false;
    return configured;
  }
  try {
    setVapidDetails(subject, publicKey, privateKey);
    configured = true;
  } catch {
    configured = false;
  }
  return configured;
}

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

/** Envoie une notification push à tous les navigateurs abonnés des utilisateurs donnés. */
export async function sendPushToUsers(userIds: string[], payload: PushPayload): Promise<void> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0 || !isPushConfigured()) return;

  const subs = await db.pushSubscription.findMany({ where: { userId: { in: unique } } });
  if (subs.length === 0) return;

  const json = JSON.stringify(payload);
  const staleIds: string[] = [];

  await Promise.allSettled(
    subs.map(async (s) => {
      try {
        const options: RequestOptions = { TTL: 3600 };
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, json, options);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // 404 / 410 : abonnement expiré → suppression
        if (status === 404 || status === 410) staleIds.push(s.id);
        else console.error("[push] échec d'envoi:", status ?? err);
      }
    })
  );

  if (staleIds.length > 0) {
    await db.pushSubscription.deleteMany({ where: { id: { in: staleIds } } });
  }
}
