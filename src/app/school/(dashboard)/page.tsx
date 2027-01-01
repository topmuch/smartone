import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import SchoolDashboardClient from "../school-dashboard-client";

export const metadata = {
  title: "Smart School — Tableau de bord",
};

/** Dashboard directeur : session vérifiée côté serveur, rôle côté client (API organisations). */
export default async function SchoolPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true },
  });
  if (membership?.role === "ENSEIGNANT") redirect("/school/enseignant");
  if (membership?.role === "GARDIEN") redirect("/school/vigile");
  return <SchoolDashboardClient userName={user.name} />;
}
