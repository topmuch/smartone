import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { organisationOrgKey } from "@/core/modules-catalog";
import ParentClient from "./parent-client";

export const metadata = {
  title: "Smart School — Espace parent",
};

/** Espace parent PWA : session vérifiée côté serveur, rôle PARENT côté API.
 *  Les modules de l'école (présence, prévenir, boîte vocale, sortie autonome)
 *  filtrent les sections affichées. */
export default async function SchoolParentPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/parent");

  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL", status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  const moduleStates = membership
    ? await getOrgModuleStates(organisationOrgKey(membership.organisation.id), "SCHOOL")
    : undefined;

  return <ParentClient userName={user.name} moduleStates={moduleStates} />;
}
