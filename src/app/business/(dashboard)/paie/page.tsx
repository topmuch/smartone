import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import PaieClient from "./paie-client";
import { guardOrgModulePage } from "@/core/modules";

export const metadata = { title: "Paie — Smart Business" };

/** Écran paie (patron) — session vérifiée serveur, rôle via /api/core/organisations. */
export default async function BusinessPaiePage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business/paie");
  const moduleBlocked = await guardOrgModulePage(user.id, "BUSINESS", "paie", "Paie du mois");
  if (moduleBlocked) return moduleBlocked;
  return <PaieClient />;
}
