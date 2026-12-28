import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ResidentsClient, type ResidentRow } from "./residents-client";

export const metadata = { title: "Résidents — Espace syndic" };

export default async function ManagerResidentsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const membershipSelect = {
    select: {
      logementId: true,
      type: true,
      isPrimary: true,
      logement: { select: { name: true } },
      createdAt: true,
    },
    orderBy: { createdAt: "asc" as const },
  };

  const [pendingUsers, residents] = await Promise.all([
    db.user.findMany({
      where: { isVerified: false, memberships: { some: { logement: { residenceId } } } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, phone: true, isVerified: true, createdAt: true, memberships: membershipSelect },
    }),
    db.user.findMany({
      where: { memberships: { some: { logement: { residenceId } } } },
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true, phone: true, isVerified: true, createdAt: true, memberships: membershipSelect },
    }),
  ]);

  const toRow = (u: (typeof pendingUsers)[number]): ResidentRow => ({
    id: u.id,
    name: u.name,
    phone: u.phone,
    isVerified: u.isVerified,
    createdAt: u.createdAt.toISOString(),
    memberships: u.memberships.map((m) => ({
      logementId: m.logementId,
      logementName: m.logement.name,
      type: m.type,
      isPrimary: m.isPrimary,
    })),
  });

  return <ResidentsClient pending={pendingUsers.map(toRow)} residents={residents.map(toRow)} />;
}
