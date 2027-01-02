import { getAuthorizedUser } from "@/lib/auth";
import { ModulesTabsClient, type ModulesTab } from "./modules-tabs-client";

export const metadata = { title: "Modules — Administration" };

/** Écran SuperAdmin « Modules » : activation par organisation, packs, journal —
 *  onglet « Conciergerie » (back-office des demandes des résidents) et
 *  onglet « Partenaires » (validation + commissions marketplace). */
export default async function SuperAdminModulesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const sp = await searchParams;
  const initialTab: ModulesTab =
    sp.tab === "conciergerie" ? "conciergerie" : sp.tab === "partenaires" ? "partenaires" : "modules";

  return <ModulesTabsClient adminName={user.name} initialTab={initialTab} />;
}
