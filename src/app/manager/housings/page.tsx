import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { HousingsClient, type FamilyAccess, type HousingCard, type PendingResident } from "./housings-client";

export const metadata = { title: "Logements — Espace syndic" };

export default async function ManagerHousingsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const now = new Date();

  const logements = await db.logement.findMany({
    where: { residenceId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      type: true,
      qrHouseCode: true,
      qrSuspended: true,
      ownerName: true,
      ownerPhone: true,
      ownerEmail: true,
      address: true,
      absenceActive: true,
      members: {
        select: {
          id: true,
          userId: true,
          isPrimary: true,
          type: true,
          user: { select: { name: true, photo: true, phone: true, email: true, civility: true } },
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
      invitations: {
        where: { status: "ACTIVE", endAt: { gte: now } },
        select: { id: true, guestName: true, type: true, startAt: true, endAt: true, usedCount: true, maxUses: true },
        orderBy: { startAt: "asc" },
      },
    },
  });

  const cards: HousingCard[] = logements.map((l) => ({
    id: l.id,
    name: l.name,
    type: l.type,
    qrHouseCode: l.qrHouseCode,
    qrSuspended: l.qrSuspended,
    ownerName: l.ownerName,
    ownerPhone: l.ownerPhone,
    ownerEmail: l.ownerEmail,
    address: l.address,
    absenceActive: l.absenceActive,
    members: l.members.map((m) => ({
      memberId: m.id,
      userId: m.userId,
      name: m.user.name,
      photo: m.user.photo,
      phone: m.user.phone,
      email: m.user.email,
      civility: m.user.civility,
      type: m.type,
      isPrimary: m.isPrimary,
    })),
    invitations: l.invitations.map((i) => ({
      id: i.id,
      guestName: i.guestName,
      type: i.type,
      startAt: i.startAt.toISOString(),
      endAt: i.endAt.toISOString(),
      usedCount: i.usedCount,
      maxUses: i.maxUses,
    })),
  }));

  // Résidents inscrits par eux-mêmes, en attente de validation par le syndic.
  const pendingMemberships = await db.logementMember.findMany({
    where: { logement: { residenceId }, user: { isVerified: false } },
    select: {
      id: true,
      type: true,
      logement: { select: { name: true } },
      user: { select: { id: true, name: true, phone: true, photo: true, civility: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const pending: PendingResident[] = pendingMemberships.map((m) => ({
    userId: m.user.id,
    name: m.user.name,
    phone: m.user.phone,
    photo: m.user.photo,
    civility: m.user.civility,
    logementName: m.logement.name,
    type: m.type,
  }));

  const residence = await db.residence.findUnique({
    where: { id: residenceId },
    select: { name: true, neighborhood: true },
  });

  return (
    <HousingsClient
      housings={cards}
      pendingResidents={pending}
      residenceName={residence?.name ?? ""}
    />
  );
}
