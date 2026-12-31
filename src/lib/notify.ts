import { db } from "@/lib/db";
import { NOTIFICATION_TYPES } from "@/lib/constants";
import { sendPushToUsers } from "@/lib/push";

type NotificationInput = {
  userIds: string[];
  title: string;
  body: string;
  type?: string;
  /** Forcer l'envoi d'une notification push navigateur (sinon types critiques uniquement). */
  push?: boolean;
};

/** Types qui déclenchent systématiquement une notification push navigateur réelle. */
const PUSH_TYPES: Set<string> = new Set([
  NOTIFICATION_TYPES.SOS,
  NOTIFICATION_TYPES.SECURITY,
  NOTIFICATION_TYPES.CHILD_HOME,
  NOTIFICATION_TYPES.FACTURE,
  NOTIFICATION_TYPES.VISITEUR,
]);

/** Crée des notifications in-app réelles + envoi Web Push (VAPID) pour les types critiques. */
export async function notifyUsers({ userIds, title, body, type, push }: NotificationInput) {
  const unique = [...new Set(userIds.filter(Boolean))];
  const notificationType = type ?? NOTIFICATION_TYPES.INFO;
  if (unique.length === 0) return;
  await db.notification.createMany({
    data: unique.map((userId) => ({
      userId,
      title,
      body,
      type: notificationType,
    })),
  });
  if (push || PUSH_TYPES.has(notificationType)) {
    await sendPushToUsers(unique, { title, body, tag: notificationType });
  }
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

/** Comptes syndic (MANAGER) d'une résidence — alerte événement à gros effectif. */
export async function syndicUserIdsOfResidence(residenceId: string) {
  const managers = await db.user.findMany({
    where: { residenceId, role: "MANAGER", blocked: false },
    select: { id: true },
  });
  return managers.map((m) => m.id);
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
