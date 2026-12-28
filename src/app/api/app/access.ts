import { db } from "@/lib/db";

export type MembershipWithLogement = Awaited<ReturnType<typeof resolveResidentMemberships>>[number];

/** Tous les rattachements résident du user (principal d'abord), logement + résidence inclus. */
export async function resolveResidentMemberships(userId: string) {
  return db.logementMember.findMany({
    where: { userId },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
}

/** Rattachement principal uniquement (actions réservées au résident principal). */
export async function resolvePrimaryMembership(userId: string) {
  return db.logementMember.findFirst({
    where: { userId, isPrimary: true },
    include: { logement: { include: { residence: true } } },
  });
}

/** Rattachement d'un membre précis, vérifié comme appartenant à un logement du user. */
export async function membershipOfUserInLogement(userId: string, logementId: string) {
  return db.logementMember.findFirst({
    where: { userId, logementId },
    include: { logement: { include: { residence: true } } },
  });
}
