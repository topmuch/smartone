import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { LogsClient } from "@/components/smartone/LogsClient";

export const metadata = { title: "Logs — Smart School" };

/** Onglet « Logs » (DIRECTEUR) : connexions et actions sensibles de SON école. */
export default async function SchoolLogsPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/logs");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true, organisationId: true },
  });
  if (membership?.role !== "DIRECTEUR") redirect("/school/enseignant");

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 lg:p-8">
      <h1 className="text-xl font-bold tracking-tight">Logs de l&apos;école</h1>
      <p className="text-sm text-muted-foreground">Connexions horodatées et actions sensibles — filtres et export CSV.</p>
      <LogsClient endpoint={`/api/school/logs?orgId=${membership.organisationId}`} />
    </div>
  );
}
