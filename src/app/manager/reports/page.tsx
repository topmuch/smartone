import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ReportsClient, type ReportRow } from "./reports-client";

export const metadata = { title: "Signalements — Espace syndic" };

export default async function ManagerReportsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const reports = await db.report.findMany({
    where: { residenceId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      location: true,
      description: true,
      photo: true,
      status: true,
      createdAt: true,
      author: { select: { name: true } },
      logement: { select: { name: true } },
    },
  });

  const rows: ReportRow[] = reports.map((r) => ({
    id: r.id,
    location: r.location,
    description: r.description,
    photo: r.photo,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    authorName: r.author.name,
    logementName: r.logement?.name ?? null,
  }));

  return <ReportsClient reports={rows} />;
}
