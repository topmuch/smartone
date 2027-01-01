import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { AnnoncesClient } from "./annonces-client";

export const metadata = { title: "Annonces — Smart School" };

/** Onglet « Annonces » (DIRECTEUR) : bandeaux texte / image / vocaux diffusés
 *  automatiquement sur le dashboard des parents à leur connexion. */
export default async function SchoolAnnoncesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/annonces");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true, organisationId: true },
  });
  if (membership?.role !== "DIRECTEUR") redirect("/school");

  return <AnnoncesClient />;
}
