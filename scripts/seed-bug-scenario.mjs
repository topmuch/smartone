// Reproduit le scénario exact du bug rapporté :
// 1 compte = résident Smart Cité + DIRECTEUR d'une école + fiche tuteur d'un élève
// (ce que fait le directeur quand il crée un tuteur depuis le dashboard école
// avec son propre compte : l'upsert ne touche pas au rôle → il reste DIRECTEUR).
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function main() {
  // Nettoyage d'un précédent run
  const old = await db.user.findUnique({ where: { email: "parent.test@smartone.dev" } });
  if (old) {
    await db.tuteur.deleteMany({ where: { userId: old.id } });
    await db.logementMember.deleteMany({ where: { userId: old.id } });
    await db.session.deleteMany({ where: { userId: old.id } });
    const org = await db.organisation.findFirst({ where: { name: "Ecole Test Bug" } });
    if (org) {
      await db.eleve.deleteMany({ where: { organisationId: org.id } });
      await db.unite.deleteMany({ where: { organisationId: org.id } });
      await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
      await db.organisation.delete({ where: { id: org.id } });
    }
    await db.user.delete({ where: { id: old.id } });
  }

  // 1) Le compte « parent test » (même profil que topmuch@gmail.com en prod :
  //    résident d'un logement Smart Cité)
  const user = await db.user.create({
    data: {
      phone: "+221770000099",
      name: "Parent Test",
      email: "parent.test@smartone.dev",
      passwordHash: await bcrypt.hash("Test2026!", 10),
      role: "RESIDENT",
      isVerified: true,
    },
  });
  const logement = await db.logement.findFirst({ select: { id: true } });
  await db.logementMember.create({
    data: { userId: user.id, logementId: logement.id, type: "RESIDENT", isPrimary: true },
  });

  // 2) L'école créée AVEC CE COMPTE comme responsable DIRECTEUR
  const org = await db.organisation.create({
    data: { name: "Ecole Test Bug", type: "SCHOOL", neighborhood: "Dieuppeul", status: "ACTIVE" },
  });
  const classe = await db.unite.create({
    data: { organisationId: org.id, type: "CLASSE", name: "CM2-A" },
  });
  await db.membreOrganisation.create({
    data: { organisationId: org.id, userId: user.id, role: "DIRECTEUR", status: "ACTIVE" },
  });

  // 3) Le directeur crée depuis le dashboard un tuteur pour un élève — avec SON
  //    PROPRE compte (comme en prod) : la fiche tuteur est liée au compte, mais
  //    l'upsert de l'appartenance ne change pas le rôle → reste DIRECTEUR.
  const eleve = await db.eleve.create({
    data: {
      organisationId: org.id,
      classeId: classe.id,
      firstName: "Aissatou",
      lastName: "Test",
      sexe: "F",
      carteCode: "ELV-TEST01",
      statut: "ACTIF",
      carteActive: true,
    },
  });
  await db.tuteur.create({
    data: {
      eleveId: eleve.id,
      userId: user.id, // ← lié immédiatement (compte existant)
      name: "Parent Test",
      phone: "+221770000099",
      relation: "MERE",
      photoUrl: "data:image/png;base64,iVBORw0KGgo=",
      isPrimary: true,
      peutRecuperer: true,
    },
  });

  console.log("Scénario créé :");
  console.log("  user:", user.email, "role:", user.role);
  console.log("  org:", org.name, org.type);
  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: org.id, userId: user.id } },
  });
  console.log("  appartenance école — rôle:", membre.role, "(statut:", membre.status + ")");
  const tuteurCount = await db.tuteur.count({ where: { userId: user.id } });
  console.log("  fiches tuteur liées:", tuteurCount);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
