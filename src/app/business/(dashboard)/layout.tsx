import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ProShell } from "@/components/smartone/ProShell";
import { getOrgModuleStates } from "@/core/modules";
import { organisationOrgKey } from "@/core/modules-catalog";

/** Coquille patron / manager commerce : sidebar type syndic. Le rôle reste vérifié
 *  côté client par chaque page via /api/core/organisations.
 *  Les modules du commerce (employés, paie…) pilotent le menu et les écrans. */
export default async function BusinessDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business");

  // Première organisation BUSINESS active du compte → ses modules.
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "BUSINESS", status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true, type: true, logo: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  const moduleStates = membership
    ? await getOrgModuleStates(organisationOrgKey(membership.organisation.id), "BUSINESS")
    : undefined;

  return (
    <ProShell
      product="business"
      userName={user.name}
      moduleStates={moduleStates}
      orgLogo={membership?.organisation.logo ?? null}
      orgName={membership?.organisation.name ?? null}
    >
      {children}
    </ProShell>
  );
}
