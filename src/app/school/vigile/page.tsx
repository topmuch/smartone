import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { organisationOrgKey } from "@/core/modules-catalog";
import VigileClient from "./vigile-client";

export const metadata = {
  title: "Smart School — Scanner vigile",
};

/** Écran scanneur vigile : session vérifiée côté serveur, rôle GARDIEN/DIRECTEUR côté API.
 *  Les modes Cantine/Bus n'apparaissent que si les modules correspondants sont actifs. */
export default async function VigilePage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/vigile");

  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL", status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  const moduleStates = membership
    ? await getOrgModuleStates(organisationOrgKey(membership.organisation.id), "SCHOOL")
    : undefined;

  return <VigileClient moduleStates={moduleStates} />;
}
