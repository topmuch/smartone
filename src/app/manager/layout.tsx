import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { ManagerShell } from "./nav-client";

export const metadata = { title: "Espace syndic" };

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager");

  const residence = user.residenceId
    ? await db.residence.findUnique({ where: { id: user.residenceId } })
    : null;

  // Modules activés pour la résidence du syndic — menu et écrans filtrés.
  const moduleStates = residence ? await getOrgModuleStates(residenceOrgKey(residence.id), "CITE") : undefined;

  return (
    <ManagerShell
      residenceName={residence?.name ?? null}
      managerName={user.name}
      hasResidence={Boolean(residence)}
      moduleStates={moduleStates}
      residenceLogo={residence?.logo ?? null}
    >
      {residence ? (
        children
      ) : (
        <div className="mx-auto max-w-xl pt-12">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
            <h1 className="text-lg font-bold text-amber-900">Aucune résidence rattachée</h1>
            <p className="mt-2 text-sm text-amber-800">
              Votre compte syndic n&apos;est rattaché à aucune résidence pour le moment.
              Contactez l&apos;administrateur SmartOne pour être rattaché à une résidence.
            </p>
          </div>
        </div>
      )}
    </ManagerShell>
  );
}
