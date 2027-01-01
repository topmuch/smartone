import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { EnseignantClient } from "./enseignant-client";

export const metadata = { title: "Ma classe — Smart School" };

/** Espace ENSEIGNANT : uniquement sa classe et ses élèves (lecture). */
export default async function SchoolEnseignantPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/enseignant");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true },
  });
  if (membership?.role === "DIRECTEUR") redirect("/school");
  if (membership?.role === "GARDIEN") redirect("/school/vigile");
  if (membership?.role !== "ENSEIGNANT") redirect("/organisations");
  return <EnseignantClient userName={user.name} />;
}
