import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { runSweep } from "@/lib/sweep";
import DashboardClient from "../dashboard-client";

export const metadata = { title: "Smart Business" };

/**
 * Dashboard patron / manager du module boutique — session vérifiée serveur,
 * rôle membre vérifié par les API. Le passage sur cette page déclenche le
 * planificateur (throttlé) : alertes ouverture / absence de pointage.
 */
export default async function BusinessPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business");

  // Planificateur : alertes Smart Business + autres modules (throttle interne).
  void runSweep().catch(() => undefined);

  return <DashboardClient />;
}
