import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ProShell } from "@/components/smartone/ProShell";
import { getOrgModuleStates } from "@/core/modules";
import { organisationOrgKey } from "@/core/modules-catalog";

/** Coquille directorat école : sidebar type syndic. Le rôle (directeur/enseignant)
 *  reste vérifié côté client par chaque page via /api/core/organisations.
 *  Les modules de l'école (cantine, bus…) pilotent le menu et les écrans. */
export default async function SchoolDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school");

  // Première organisation SCHOOL active du compte → ses modules + rôle.
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL", status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true, type: true, logo: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const moduleStates = membership
    ? await getOrgModuleStates(organisationOrgKey(membership.organisation.id), "SCHOOL")
    : undefined;

  return (
    <ProShell
      product="school"
      userName={user.name}
      moduleStates={moduleStates}
      schoolRole={membership?.role ?? undefined}
      orgLogo={membership?.organisation.logo ?? null}
      orgName={membership?.organisation.name ?? null}
    >
      {children}
    </ProShell>
  );
}
