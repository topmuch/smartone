import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { Blocks } from "lucide-react";
import ModulesClient from "./modules-client";

export const metadata = { title: "Modules — Administration" };

/** Écran SuperAdmin « Modules » : activation par organisation, packs, journal. */
export default async function SuperAdminModulesPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) redirect("/login?next=/superadmin/modules");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <Blocks className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Modules</h1>
          <p className="text-sm text-muted-foreground">
            Activez ou désactivez chaque fonctionnalité, organisation par organisation. Désactiver un module cache ses
            écrans et bloque ses API — les données sont conservées intactes et réapparaissent à la réactivation.
          </p>
        </div>
      </div>
      <ModulesClient adminName={user.name} />
    </div>
  );
}
