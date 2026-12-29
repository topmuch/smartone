// Script jetable : purge des organisations de test créées par test-modules.mjs.
// Usage : bunx tsx scripts/cleanup-modules.ts
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const orgs = await db.organisation.findMany({
    where: { name: { in: ["École Les Petits Princes", "Sandaga & HLM"] } },
    select: { id: true },
  });
  for (const org of orgs) {
    const eleves = await db.eleve.findMany({ where: { organisationId: org.id }, select: { id: true } });
    const eleveIds = eleves.map((e) => e.id);
    const unites = await db.unite.findMany({ where: { organisationId: org.id }, select: { id: true } });

    await db.scans.deleteMany({ where: { organisationId: org.id } });
    await db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleveIds } } });
    await db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleveIds } } });
    await db.affectationBus.deleteMany({ where: { eleveId: { in: eleveIds } } });
    await db.bus.deleteMany({ where: { organisationId: org.id } });
    await db.tuteur.deleteMany({ where: { eleveId: { in: eleveIds } } });
    await db.eleve.deleteMany({ where: { organisationId: org.id } });
    await db.anneeScolaire.deleteMany({ where: { organisationId: org.id } });
    await db.messagesVocaux.deleteMany({ where: { organisationId: org.id } });
    // Business : les employés (et leurs affectations) puis les statuts boutiques
    // doivent partir AVANT les unités (FK restrict sur unites).
    await db.affectationEmploye.deleteMany({ where: { OR: [{ employe: { organisationId: org.id } }, { unite: { organisationId: org.id } }] } });
    await db.lignePaie.deleteMany({ where: { periode: { organisationId: org.id } } });
    await db.employe.deleteMany({ where: { organisationId: org.id } });
    await db.statutBoutiqueJour.deleteMany({ where: { unite: { organisationId: org.id } } });
    await db.periodePaie.deleteMany({ where: { organisationId: org.id } });
    await db.unite.deleteMany({ where: { id: { in: unites.map((u) => u.id) } } });
    await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
    await db.organisation.delete({ where: { id: org.id } });
    console.log("org purgée:", org.id);
  }
  // Utilisateurs de test sans organisation (orphelins)
  const users = await db.user.findMany({
    where: { name: { startsWith: "Test " }, phone: { startsWith: "+22177" } },
    include: { _count: { select: { membresOrganisations: true } } },
  });
  for (const u of users) {
    if (u._count.membresOrganisation === 0 && u.role === "RESIDENT") {
      await db.session.deleteMany({ where: { userId: u.id } });
      await db.notification.deleteMany({ where: { userId: u.id } });
      await db.user.delete({ where: { id: u.id } });
      console.log("user orphelin supprimé:", u.phone);
    }
  }
  await db.$disconnect();
}

main();
