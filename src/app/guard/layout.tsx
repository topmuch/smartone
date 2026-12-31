import { redirect } from "next/navigation";
import { Building2, ShieldAlert } from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { Card, CardContent } from "@/components/ui/card";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import { GuardNav } from "./guard-nav";

export const metadata = {
  title: "Guérite",
};

/** Coquille du module gardien : session GUARD obligatoire, barre sombre + navigation. */
export default async function GuardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard");

  const residence = user.residenceId
    ? await db.residence.findUnique({
        where: { id: user.residenceId },
        select: { id: true, name: true, neighborhood: true },
      })
    : null;

  // Modules activés pour la résidence de la guérite (SOS critique toujours actif).
  const moduleStates = residence ? await getOrgModuleStates(residenceOrgKey(residence.id), "CITE") : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 bg-[#052a1f] shadow-md">
        <div className="mx-auto w-full max-w-2xl px-4 pb-2.5 pt-3">
          <div className="flex items-center justify-between gap-3">
            <SmartOneLogo dark className="[&_svg]:size-8" />
            <div className="flex items-center gap-1.5">
              {residence ? (
                <div className="flex min-w-0 flex-col items-end gap-0.5">
                  <span className="inline-flex max-w-[52vw] items-center gap-1.5 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-100">
                    <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{residence.name}</span>
                  </span>
                  <span className="max-w-[52vw] truncate text-[11px] font-medium text-emerald-100/60">{user.name}</span>
                </div>
              ) : (
                <span className="rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-300">
                  Sans résidence
                </span>
              )}
              <LogoutIconButton
                label="Se déconnecter de la guérite"
                className="text-emerald-100/80 hover:bg-white/10 hover:text-white"
              />
            </div>
          </div>
        </div>
        {residence ? <GuardNav moduleStates={moduleStates} /> : null}
      </header>

      {residence ? (
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-4">{children}</main>
      ) : (
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-16 pt-8">
          <Card className="border-amber-200">
            <CardContent className="flex flex-col items-center gap-3 px-6 py-10 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-100">
                <ShieldAlert className="h-7 w-7 text-amber-600" aria-hidden="true" />
              </span>
              <p className="text-lg font-bold text-stone-900">Aucune résidence affectée</p>
              <p className="text-sm text-muted-foreground">
                Contactez le syndic pour être rattaché à une résidence et accéder à la guérite SmartOne.
              </p>
            </CardContent>
          </Card>
        </main>
      )}
    </div>
  );
}
