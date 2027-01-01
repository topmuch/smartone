import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { ComptesClient } from "./comptes-client";

export const metadata = { title: "Comptes — Smart School" };

/** Onglet « Comptes » (DIRECTEUR) : enseignants et gardiens de l'école. */
export default async function SchoolComptesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/comptes");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true },
  });
  if (membership?.role !== "DIRECTEUR") redirect("/school/enseignant");
  return <ComptesClient />;
}
