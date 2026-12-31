import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { Package } from "lucide-react";
import PacksClient from "./packs-client";

export const metadata = { title: "Packs — Administration" };

/** Écran SuperAdmin « Packs » : créateur de packs personnalisés par produit. */
export default async function SuperAdminPacksPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) redirect("/login?next=/superadmin/packs");

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <Package className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Packs</h1>
          <p className="text-sm text-muted-foreground">
            Créez, modifiez, dupliquez et archivez vos propres packs de modules, produit par produit. Un pack est un
            modèle appliqué à un instant donné : le modifier ne change jamais les organisations qui l&apos;utilisent
            déjà — la réapplication est une action séparée, avec aperçu et confirmation.
          </p>
        </div>
      </div>
      <PacksClient adminName={user.name} />
    </div>
  );
}
