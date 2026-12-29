import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import SchoolDashboardClient from "../school-dashboard-client";

export const metadata = {
  title: "Smart School — Tableau de bord",
};

/** Dashboard directeur : session vérifiée côté serveur, rôle côté client (API organisations). */
export default async function SchoolPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school");
  return <SchoolDashboardClient userName={user.name} />;
}
