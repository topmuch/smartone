import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import ElevesClient from "./eleves-client";

export const metadata = {
  title: "Smart School — Élèves",
};

/** Écran élèves (directeur) : session vérifiée côté serveur. */
export default async function SchoolElevesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/eleves");
  return <ElevesClient />;
}
