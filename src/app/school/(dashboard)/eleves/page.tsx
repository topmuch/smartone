import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ElevesClient from "./eleves-client";

export const metadata = {
  title: "Smart School — Élèves",
};

/** Écran élèves (directeur) : session vérifiée côté serveur. */
export default async function SchoolElevesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/eleves");
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL" } },
    select: { role: true },
  });
  if (membership?.role === "ENSEIGNANT") redirect("/school/enseignant");
  if (membership?.role === "GARDIEN") redirect("/school/vigile");
  return <ElevesClient />;
}
