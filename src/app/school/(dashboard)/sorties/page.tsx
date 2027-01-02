import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { SortiesClient } from "./sorties-client";

export const metadata = { title: "Sorties scolaires — Smart School" };

/** Onglet « Sorties scolaires » : l'ENSEIGNANT crée et pilote les sorties
 *  de ses classes ; le DIRECTEUR voit toutes les sorties de l'école et
 *  peut les annuler ou les terminer. Pendant une sortie (départ confirmé),
 *  la fiche QR publique des participants bascule sur l'enseignant. */
export default async function SchoolSortiesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/sorties");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL", status: { not: "PENDING" } } },
    select: { role: true },
  });
  if (membership?.role === "GARDIEN") redirect("/school/vigile");
  if (membership?.role !== "ENSEIGNANT" && membership?.role !== "DIRECTEUR") redirect("/organisations");
  return <SortiesClient />;
}
