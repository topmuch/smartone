import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import EmployesClient from "./employes-client";
import { guardOrgModulePage } from "@/core/modules";

export const metadata = { title: "Employés — Smart Business" };

/** Écran gestion des employés — session vérifiée serveur, rôle via /api/core/organisations. */
export default async function BusinessEmployesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business/employes");
  const moduleBlocked = await guardOrgModulePage(user.id, "BUSINESS", "employes", "Employés & boutiques");
  if (moduleBlocked) return moduleBlocked;
  return <EmployesClient />;
}
