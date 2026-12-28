import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import HistoryClient from "./history-client";
import type { GuardScanDto } from "@/app/guard/types";

export const metadata = {
  title: "Historique des scans",
};

/** Historique des scans : les 60 derniers passages de la résidence. */
export default async function GuardHistoryPage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard/history");

  const residenceId = user.residenceId;
  // Le layout affiche déjà la carte "Aucune résidence affectée" dans ce cas.
  if (!residenceId) return null;

  const logements = await db.logement.findMany({
    where: { residenceId },
    select: { id: true },
  });

  const scans = await db.scan.findMany({
    where: { logementId: { in: logements.map((logement) => logement.id) } },
    include: { logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  const rows: GuardScanDto[] = scans.map((scan) => ({
    id: scan.id,
    personName: scan.personName,
    personType: scan.personType,
    direction: scan.direction,
    result: scan.result,
    logementName: scan.logement.name,
    scannedByName: scan.scannedByName,
    createdAt: scan.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-stone-900">Historique des scans</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Les 60 derniers passages enregistrés à la guérite.
        </p>
      </div>
      <HistoryClient scans={rows} />
    </div>
  );
}
