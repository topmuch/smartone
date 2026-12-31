import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ReportsClient from "./reports-client";
import { guardResidentModulePage } from "@/core/modules";

export default async function ReportsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");
  const moduleBlocked = await guardResidentModulePage(user.id, "signalements", "Signalements");
  if (moduleBlocked) return moduleBlocked;

  const reports = await db.report.findMany({
    where: { authorId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { logement: true },
  });

  return (
    <ReportsClient
      reports={reports.map((r) => ({
        id: r.id,
        description: r.description,
        location: r.location,
        photo: r.photo,
        status: r.status,
        logementName: r.logement?.name ?? null,
        createdAt: r.createdAt.toISOString(),
      }))}
    />
  );
}
