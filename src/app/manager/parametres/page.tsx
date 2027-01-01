import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { OrgLogoCard } from "@/components/smartone/OrgLogoCard";
import { Settings } from "lucide-react";

export const metadata = { title: "Espace syndic — Paramètres" };

/** Paramètres de la résidence (Smart Cité) : logo affiché sur le scanner
 *  gardien, les dashboards syndic / résident et les cartes QR publiques. */
export default async function ManagerParametresPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/parametres");

  const residence = user.residenceId
    ? await db.residence.findUnique({ where: { id: user.residenceId }, select: { id: true, name: true, logo: true } })
    : null;

  if (!residence) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Settings className="h-6 w-6 text-emerald-700" aria-hidden="true" />
          Paramètres
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{residence.name} — identité visible sur toute la résidence.</p>
      </div>
      <OrgLogoCard
        orgId={residence.id}
        initialLogo={residence.logo}
        label="Logo de la résidence"
        hint="Affiché sur le scanner gardien, le dashboard syndic, l'espace résident et les cartes QR."
      />
    </div>
  );
}
