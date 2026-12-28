import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { getAuthorizedUser } from "@/lib/auth";

/** Centre de notifications de l'utilisateur connecté. */
export async function GET(request: Request) {
  const user = await getAuthorizedUser([]);
  if (!user) return jsonError("Non authentifié", 401);

  const url = new URL(request.url);
  const unreadOnly = url.searchParams.get("unread") === "1";

  const notifications = await db.notification.findMany({
    where: { userId: user.id, ...(unreadOnly ? { read: false } : {}) },
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  const unreadCount = await db.notification.count({ where: { userId: user.id, read: false } });

  return jsonOk({ notifications, unreadCount });
}

/** Marquer comme lues (tout, ou une liste d'identifiants). */
export async function POST(request: Request) {
  const user = await getAuthorizedUser([]);
  if (!user) return jsonError("Non authentifié", 401);

  let body: { ids?: string[]; all?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (body.all) {
    await db.notification.updateMany({ where: { userId: user.id, read: false }, data: { read: true } });
  } else if (body.ids?.length) {
    await db.notification.updateMany({ where: { userId: user.id, id: { in: body.ids } }, data: { read: true } });
  } else {
    return jsonError("Rien à marquer comme lu.");
  }
  return jsonOk({ ok: true });
}
