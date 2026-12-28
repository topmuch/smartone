import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { HousingsClient, type HousingCard } from "./housings-client";

export const metadata = { title: "Logements — Espace syndic" };

export default async function ManagerHousingsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const logements = await db.logement.findMany({
    where: { residenceId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      type: true,
      qrHouseCode: true,
      absenceActive: true,
      members: {
        select: {
          userId: true,
          isPrimary: true,
          type: true,
          user: { select: { name: true, photo: true } },
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      },
    },
  });

  const cards: HousingCard[] = logements.map((l) => ({
    id: l.id,
    name: l.name,
    type: l.type,
    qrHouseCode: l.qrHouseCode,
    absenceActive: l.absenceActive,
    members: l.members.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      photo: m.user.photo,
      type: m.type,
      isPrimary: m.isPrimary,
    })),
  }));

  return <HousingsClient housings={cards} />;
}
