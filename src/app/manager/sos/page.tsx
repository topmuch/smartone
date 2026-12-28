import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { ManagerSosClient } from "./sos-client";

export const metadata = { title: "Historique SOS — Syndic" };

export default async function ManagerSosPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/sos");
  if (!user.residenceId) redirect("/manager");

  const alerts = await db.sosAlerte.findMany({
    where: { residenceId: user.residenceId },
    include: { logement: { select: { name: true } }, author: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return (
    <ManagerSosClient
      alerts={alerts.map((a) => ({
        id: a.id,
        logementName: a.logement.name,
        authorName: a.author.name,
        message: a.message,
        statut: a.statut,
        prisEnChargePar: a.prisEnChargePar,
        createdAt: a.createdAt.toISOString(),
        closedAt: a.closedAt?.toISOString() ?? null,
      }))}
    />
  );
}
