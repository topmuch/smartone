// Script jetable de validation fonctionnelle du module school (supprimé après usage).
// Crée un jeu de données temporaire et des sessions de test, puis exporte les IDs.
import { randomBytes } from "crypto";
import { writeFileSync } from "fs";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function code6(): string {
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHANUM.charAt(Math.floor(Math.random() * ALPHANUM.length));
  return out;
}

async function cleanLeftovers() {
  const orgs = await db.organisation.findMany({ where: { name: { startsWith: "École Smoke " } }, select: { id: true } });
  for (const org of orgs) {
    const unites = await db.unite.findMany({ where: { organisationId: org.id }, select: { id: true } });
    const eleves = await db.eleve.findMany({ where: { organisationId: org.id }, select: { id: true } });
    await db.scans.deleteMany({ where: { organisationId: org.id } });
    await db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.tuteur.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.eleve.deleteMany({ where: { organisationId: org.id } });
    await db.unite.deleteMany({ where: { id: { in: unites.map((u) => u.id) } } });
    await db.anneeScolaire.deleteMany({ where: { organisationId: org.id } });
    await db.messagesVocaux.deleteMany({ where: { organisationId: org.id } });
    await db.sweepState.deleteMany({ where: { key: { startsWith: `school-nonarrive-${org.id}` } } });
    await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
    await db.organisation.delete({ where: { id: org.id } });
  }
  await db.user.deleteMany({ where: { name: { endsWith: " Test" }, phone: { startsWith: "+221770" } } });
  await db.session.deleteMany({ where: { user: { name: { endsWith: " Test" }, phone: { startsWith: "+221770" } } } });
  await db.notification.deleteMany({ where: { title: { contains: "n'est pas encore arrivé" } } });
}

async function main() {
  await cleanLeftovers();

  const suffix = randomBytes(3).toString("hex");
  const directeur = await db.user.create({
    data: { phone: `+22177010${suffix}`, name: "Directeur Test", role: "RESIDENT" },
  });
  const parent = await db.user.create({
    data: { phone: `+22177020${suffix}`, name: "Parent Test", role: "RESIDENT" },
  });
  const vigile = await db.user.create({
    data: { phone: `+22177030${suffix}`, name: "Vigile Test", role: "RESIDENT" },
  });
  const org = await db.organisation.create({
    data: {
      name: `École Smoke ${suffix}`,
      type: "SCHOOL",
      neighborhood: "Mermoz",
      config: JSON.stringify({
        horaires: { debutClasseHour: 0, finClasseHour: 24 },
        alertes: { nonArriveHour: 0, nonArriveMinute: 0 },
        theme: { primary: "#065f46" },
      }),
    },
  });
  const annee = await db.anneeScolaire.create({
    data: { organisationId: org.id, label: `2026-2027-${suffix}`, isActive: true },
  });
  await db.membreOrganisation.createMany({
    data: [
      { organisationId: org.id, userId: directeur.id, role: "DIRECTEUR" },
      { organisationId: org.id, userId: parent.id, role: "PARENT" },
      { organisationId: org.id, userId: vigile.id, role: "GARDIEN" },
    ],
  });
  const classe = await db.unite.create({
    data: {
      organisationId: org.id,
      type: "CLASSE",
      name: `CM2-A-${suffix}`,
      details: JSON.stringify({ niveau: "CM2", sortieMode: "TUTEUR_REQUIS" }),
    },
  });

  // Élève A avec 2 tuteurs (le 2e a un compte parent)
  const eleveA = await db.eleve.create({
    data: {
      organisationId: org.id,
      classeId: classe.id,
      anneeScolaireId: annee.id,
      firstName: "Awa",
      lastName: `Diop${suffix}`,
      carteCode: `ELV-${code6()}`,
      tuteurs: {
        create: [
          {
            name: "Maman Awa",
            phone: `+22177040${suffix}`,
            relation: "MERE",
            photoUrl: "data:image/jpeg;base64,/9j/test",
            isPrimary: true,
            peutRecuperer: true,
          },
          {
            name: "Papa Awa",
            phone: parent.phone,
            relation: "PERE",
            photoUrl: "data:image/jpeg;base64,/9j/test2",
            isPrimary: false,
            peutRecuperer: true,
            userId: parent.id,
          },
        ],
      },
    },
    include: { tuteurs: true },
  });

  // Élève B en classe autonome
  const classeAuto = await db.unite.create({
    data: {
      organisationId: org.id,
      type: "CLASSE",
      name: `CM2-B-${suffix}`,
      details: JSON.stringify({ niveau: "CM2", sortieMode: "AUTONOME" }),
    },
  });
  const eleveB = await db.eleve.create({
    data: {
      organisationId: org.id,
      classeId: classeAuto.id,
      firstName: "Modou",
      lastName: `Fall${suffix}`,
      carteCode: `ELV-${code6()}`,
      tuteurs: {
        create: {
          name: "Maman Modou",
          phone: `+22177050${suffix}`,
          relation: "MERE",
          photoUrl: "data:image/jpeg;base64,/9j/test3",
          isPrimary: true,
        },
      },
    },
  });

  // Sessions (cookies) pour les 3 comptes
  const tA = randomBytes(24).toString("hex");
  const tP = randomBytes(24).toString("hex");
  const tV = randomBytes(24).toString("hex");
  await db.session.createMany({
    data: [
      { token: tA, userId: directeur.id, expiresAt: new Date(Date.now() + 86_400_000) },
      { token: tP, userId: parent.id, expiresAt: new Date(Date.now() + 86_400_000) },
      { token: tV, userId: vigile.id, expiresAt: new Date(Date.now() + 86_400_000) },
    ],
  });

  const state = {
    suffix,
    orgId: org.id,
    directeurCookie: tA,
    parentCookie: tP,
    vigileCookie: tV,
    classeId: classe.id,
    classeAutoId: classeAuto.id,
    eleveAId: eleveA.id,
    eleveACode: eleveA.carteCode,
    eleveBId: eleveB.id,
    eleveBCode: eleveB.carteCode,
    tuteurAId: eleveA.tuteurs.find((t) => !t.userId)?.id,
    tuteurPapaId: eleveA.tuteurs.find((t) => Boolean(t.userId))?.id,
    parentUserId: parent.id,
  };
  writeFileSync("/tmp/school-smoke.json", JSON.stringify(state, null, 2));
  console.log(JSON.stringify(state, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
