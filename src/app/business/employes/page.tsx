import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import EmployesClient from "./employes-client";

export const metadata = { title: "Employés — Smart Business" };

/** Écran gestion des employés — session vérifiée serveur, rôle via /api/core/organisations. */
export default async function BusinessEmployesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business/employes");
  return <EmployesClient />;
}
