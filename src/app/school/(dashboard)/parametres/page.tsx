import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import SchoolDashboardClient from "../../school-dashboard-client";

export const metadata = {
  title: "Smart School — Paramètres",
};

/** Paramètres de l'école (DIRECTEUR) : logo, horaires et calendrier de
 *  fermeture — l'onglet « Paramètres » de la sidebar. */
export default async function SchoolParametresPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/parametres");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true },
  });
  if (membership?.role !== "DIRECTEUR") redirect("/school");
  return <SchoolDashboardClient userName={user.name} view="parametres" />;
}
