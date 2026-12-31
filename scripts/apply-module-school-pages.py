#!/usr/bin/env python3
"""Gardes écran école : cantine-bus (anyOf cantine|bus), vigile modes via client,
parent sections via props. Ajoute les gardes serveur sur cantine-bus."""
import pathlib

# ── cantine-bus page : garde anyOf (cantine OU bus) ──
p = pathlib.Path("/home/z/my-project/src/app/school/(dashboard)/cantine-bus/page.tsx")
src = p.read_text()
if "guardSchoolCantineBus" not in src:
    src = src.replace(
        'import { getAuthorizedUser } from "@/lib/auth";',
        'import { getAuthorizedUser } from "@/lib/auth";\nimport { db } from "@/lib/db";\nimport { ModuleDesactive } from "@/components/smartone/ModuleDesactive";\nimport { getOrgModuleStates } from "@/core/modules";\nimport { organisationOrgKey } from "@/core/modules-catalog";'
    )
    src = src.replace(
        'export default async function CantineBusPage() {\n  const user = await getAuthorizedUser([]);\n  if (!user) redirect("/login?next=/school/cantine-bus");\n  return <CantineBusClient />;\n}',
        '''export default async function CantineBusPage() {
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
}'''
    )
    p.write_text(src)
    print("OK school/cantine-bus (anyOf)")
