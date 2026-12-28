import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { EspacesClient } from "./espaces-client";

export const metadata = { title: "Espaces communs — Syndic" };

export default async function ManagerEspacesPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/espaces");
  if (!user.residenceId) redirect("/manager");

  const espaces = await db.espace.findMany({
    where: { residenceId: user.residenceId },
    orderBy: { createdAt: "asc" },
  });

  return (
    <EspacesClient
      espaces={espaces.map((e) => ({
        id: e.id,
        name: e.name,
        icon: e.icon,
        capacity: e.capacity,
        openHour: e.openHour,
        closeHour: e.closeHour,
        slotMinutes: e.slotMinutes,
        active: e.active,
      }))}
    />
  );
}
