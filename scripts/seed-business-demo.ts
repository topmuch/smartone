/**
 * Seed Smart Business démo — organisation ACTIVE + patron + boutique géolocalisée + employé.
 * Idempotent : ne recrée rien si l'organisation démo existe déjà.
 * Usage : DATABASE_URL=file:/home/z/my-project/db/custom.db bunx tsx scripts/seed-business-demo.ts
 */
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const db = new PrismaClient();

const ROUNDS = 10;
const EMAIL_PATRON = "patron@smartone.pro";
const EMAIL_EMPLOYE = "employe@smartone.pro";
const ORG_NAME = "Boutique Almadies Démo";

async function main() {
  const existingOrg = await db.organisation.findFirst({ where: { name: ORG_NAME, type: "BUSINESS" } });
  if (existingOrg) {
    console.log("Organisation démo déjà présente — rien à faire.");
    return;
  }

  const org = await db.organisation.create({
    data: { name: ORG_NAME, type: "BUSINESS", status: "ACTIVE", neighborhood: "Almadies, Dakar" },
  });
  console.log(`Organisation créée: ${org.id}`);

  // Patron
  let patron = await db.user.findUnique({ where: { email: EMAIL_PATRON } });
  if (!patron) {
    patron = await db.user.create({
      data: {
        phone: "+221776000111",
        name: "Patron Démo",
        email: EMAIL_PATRON,
        passwordHash: await hash("Patron2026!", ROUNDS),
        role: "RESIDENT",
        isVerified: true,
      },
    });
  }
  await db.membreOrganisation.upsert({
    where: { organisationId_userId: { organisationId: org.id, userId: patron.id } },
    create: { organisationId: org.id, userId: patron.id, role: "PATRON", status: "ACTIVE" },
    update: { role: "PATRON", status: "ACTIVE" },
  });

  // Employé
  let employeUser = await db.user.findUnique({ where: { email: EMAIL_EMPLOYE } });
  if (!employeUser) {
    employeUser = await db.user.create({
      data: {
        phone: "+221776000222",
        name: "Awa Employée Démo",
        email: EMAIL_EMPLOYE,
        passwordHash: await hash("Employe2026!", ROUNDS),
        role: "RESIDENT",
        isVerified: true,
      },
    });
  }
  await db.membreOrganisation.upsert({
    where: { organisationId_userId: { organisationId: org.id, userId: employeUser.id } },
    create: { organisationId: org.id, userId: employeUser.id, role: "EMPLOYE", status: "ACTIVE" },
    update: { role: "EMPLOYE", status: "ACTIVE" },
  });

  // Boutique géolocalisée (Almadies, Dakar) — rayon 150 m
  const boutique = await db.unite.create({
    data: {
      organisationId: org.id,
      type: "BOUTIQUE",
      name: "Boutique Almadies",
      code: "BQE-DEMO01",
      details: JSON.stringify({
        lat: 14.74125,
        lng: -17.51257,
        rayonM: 150,
        horaireParJour: {
          "1": { openHour: 8, closeHour: 20 },
          "2": { openHour: 8, closeHour: 20 },
          "3": { openHour: 8, closeHour: 20 },
          "4": { openHour: 8, closeHour: 20 },
          "5": { openHour: 8, closeHour: 20 },
          "6": { openHour: 9, closeHour: 19 },
          "7": { openHour: 10, closeHour: 14 },
        },
      }),
    },
  });

  // Employé lié + affectation
  const employe = await db.employe.create({
    data: {
      organisationId: org.id,
      userId: employeUser.id,
      poste: "Vendeuse",
      salaryType: "MENSUEL",
      salaireBase: 100000,
      tauxHeureSup: 1500,
      totpSecret: "DEMOSECRETDEMOSECRETDEMO",
    },
  });
  await db.affectationEmploye.create({
    data: { employeId: employe.id, uniteId: boutique.id, days: "1,2,3,4,5,6,7", startHour: 8, endHour: 20 },
  });

  console.log("Seed business démo terminée :");
  console.log(`  Patron  : ${EMAIL_PATRON} / Patron2026!`);
  console.log(`  Employé : ${EMAIL_EMPLOYE} / Employe2026!`);
  console.log(`  Boutique: ${boutique.name} (lat 14.74125, lng -17.51257, rayon 150 m)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
