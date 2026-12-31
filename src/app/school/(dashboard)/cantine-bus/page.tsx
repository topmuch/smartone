import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ModuleDesactive } from "@/components/smartone/ModuleDesactive";
import { getOrgModuleStates } from "@/core/modules";
import { organisationOrgKey } from "@/core/modules-catalog";
import CantineBusClient from "./cantine-bus-client";

export const metadata = {
  title: "Smart School — Cantine & Bus",
};

/** Gestion cantine + bus scolaire : session vérifiée côté serveur, rôle côté client. */
export default async function CantineBusPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/cantine-bus");

  // Modules « Cantine » et « Bus » — page visible si l'un des deux est actif.
  const membership = await db.membreOrganisation.findFirst({
    where: { userId: user.id, status: "ACTIVE", organisation: { type: "SCHOOL", status: { not: "PENDING" } } },
    include: { organisation: { select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (membership) {
    const states = await getOrgModuleStates(organisationOrgKey(membership.organisation.id), "SCHOOL");
    if (states.cantine === false && states.bus === false) {
      return <ModuleDesactive moduleLabel="Cantine & Bus" backHref="/school" backLabel="Retour au tableau de bord" />;
    }
  }
  return <CantineBusClient />;
}
