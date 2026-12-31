import { getAuthorizedUser } from "@/lib/auth";
import { OrgAdminClient } from "../org-admin-client";

export const metadata = { title: "Écoles — Administration" };

/** Onglet Écoles (Smart School) : création + identifiants des responsables. */
export default async function SuperAdminEcolesPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <OrgAdminClient orgType="SCHOOL" />;
}
