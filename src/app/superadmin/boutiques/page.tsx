import { getAuthorizedUser } from "@/lib/auth";
import { OrgAdminClient } from "../org-admin-client";

export const metadata = { title: "Boutiques — Administration" };

/** Onglet Boutiques (Smart Business) : création + identifiants du patron. */
export default async function SuperAdminBoutiquesPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <OrgAdminClient orgType="BUSINESS" />;
}
