import { getAuthorizedUser } from "@/lib/auth";
import { EcolesClient } from "./ecoles-client";

export const metadata = { title: "Écoles — Administration" };

/** Onglet Écoles (Smart School) : création + gestion des comptes + corbeille. */
export default async function SuperAdminEcolesPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <EcolesClient userName={user.name} />;
}
