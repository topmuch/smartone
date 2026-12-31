import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import PushRegistrar from "@/components/smartone/PushRegistrar";
import NotificationsBell from "./notifications-bell";
import BottomNav from "./bottom-nav";

/** Coquille de l'espace résident : entête sticky, contenu centré, navigation basse. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
  });
  if (memberships.length === 0) redirect("/onboarding");

  const main = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!main) redirect("/onboarding");

  const residence = main.logement.residence;

  // Modules activés pour CETTE résidence — pilotés par le SuperAdmin.
  const moduleStates = await getOrgModuleStates(residenceOrgKey(residence.id), "CITE");

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-40 bg-[#052a1f] shadow-md">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-1">
            <SmartOneLogo dark className="shrink-0 scale-[0.72] origin-left md:scale-100" />
            <div className="ml-0.5 flex min-w-0 flex-col border-l border-emerald-800 pl-2.5 sm:pl-3">
              <span className="truncate text-[13px] font-semibold text-emerald-50 md:text-sm">{residence.name}</span>
              <span className="truncate text-[11px] text-emerald-300/80">
                {main.logement.name} · {residence.neighborhood}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <NotificationsBell />
            <LogoutIconButton
              label="Se déconnecter"
              className="text-emerald-100/80 hover:bg-white/10 hover:text-white"
            />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4">{children}</main>

      <BottomNav moduleStates={moduleStates} />
      <PushRegistrar />
    </div>
  );
}
