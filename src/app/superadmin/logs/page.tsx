import { getAuthorizedUser } from "@/lib/auth";
import { LogsClient } from "@/components/smartone/LogsClient";

export const metadata = { title: "Logs — Administration" };

/** Logs du superadmin : toutes les écoles, filtre par école. */
export default async function SuperAdminLogsPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 lg:p-8">
      <h1 className="text-xl font-bold tracking-tight">Logs — toutes les écoles</h1>
      <p className="text-sm text-muted-foreground">Connexions et actions sensibles, filtrables par école et par personne.</p>
      <LogsClient endpoint="/api/superadmin/logs" isAdmin />
    </div>
  );
}
