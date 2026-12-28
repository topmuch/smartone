import { db } from "@/lib/db";
import { NOTIFICATION_TYPES } from "@/lib/constants";

type NotificationInput = {
  userIds: string[];
  title: string;
  body: string;
  type?: string;
};

/** Crée des notifications in-app réelles (centre de notifications + Notification API navigateur côté client). */
export async function notifyUsers({ userIds, title, body, type }: NotificationInput) {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return;
  await db.notification.createMany({
    data: unique.map((userId) => ({
      userId,
      title,
      body,
      type: type ?? NOTIFICATION_TYPES.INFO,
    })),
  });
}

/** Tous les résidents (principaux + membres) d'un logement. */
export async function memberUserIdsOfLogement(logementId: string) {
  const members = await db.logementMember.findMany({ where: { logementId }, select: { userId: true } });
  return members.map((m) => m.userId);
}

/** Résidents principaux d'un logement. */
export async function primaryUserIdsOfLogement(logementId: string) {
  const members = await db.logementMember.findMany({
    where: { logementId, isPrimary: true },
    select: { userId: true },
  });
  return members.map((m) => m.userId);
}

/** Gardiens + syndic d'une résidence (alertes sécurité). */
export async function staffUserIdsOfResidence(residenceId: string) {
  const staff = await db.user.findMany({
    where: { residenceId, role: { in: ["GUARD", "MANAGER"] } },
    select: { id: true },
  });
  return staff.map((s) => s.id);
}

/** Tous les utilisateurs rattachés à une résidence (membres de logements + staff). */
export async function allUserIdsOfResidence(residenceId: string) {
  const housings = await db.logement.findMany({ where: { residenceId }, select: { id: true } });
  const members = await db.logementMember.findMany({
    where: { logementId: { in: housings.map((h) => h.id) } },
    select: { userId: true },
  });
  const staff = await staffUserIdsOfResidence(residenceId);
  return [...new Set([...members.map((m) => m.userId), ...staff])];
}
