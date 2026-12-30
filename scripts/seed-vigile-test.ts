// Seed de test — bloc 2 (flux vigile Smart School). Jeu de données complet :
// directeur / vigile / parent (compte), classes TUTEUR_REQUIS + AUTONOME,
// élèves F/M, tuteurs, personne autorisée, abonnement cantine, bus.
// Écrit l'état dans /tmp/vigile-test.json. Nettoie les précédentes exécutions.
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
  const orgs = await db.organisation.findMany({ where: { name: { startsWith: "École Bloc2 " } }, select: { id: true } });
  for (const org of orgs) {
    const unites = await db.unite.findMany({ where: { organisationId: org.id }, select: { id: true } });
    const eleves = await db.eleve.findMany({ where: { organisationId: org.id }, select: { id: true } });
    await db.scans.deleteMany({ where: { organisationId: org.id } });
    await db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.alerteNonArrive.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.affectationBus.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.bus.deleteMany({ where: { organisationId: org.id } });
    await db.personneAutorisee.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.tuteur.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.eleve.deleteMany({ where: { organisationId: org.id } });
    await db.unite.deleteMany({ where: { id: { in: unites.map((u) => u.id) } } });
    await db.anneeScolaire.deleteMany({ where: { organisationId: org.id } });
    await db.messagesVocaux.deleteMany({ where: { organisationId: org.id } });
    await db.sweepState.deleteMany({ where: { key: { startsWith: `school-nonarrive-${org.id}` } } });
    await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
    await db.organisation.delete({ where: { id: org.id } });
  }
  await db.user.deleteMany({ where: { name: { endsWith: " Bloc2" } } });
  await db.session.deleteMany({ where: { user: { name: { endsWith: " Bloc2" } } } });
}

async function main() {
  await cleanLeftovers();

  const suffix = randomBytes(3).toString("hex");
  const directeur = await db.user.create({
    data: { phone: `+22177060${suffix}`, name: `Directeur Bloc2-${suffix}`, role: "RESIDENT" },
  });
  const parent = await db.user.create({
    data: { phone: `+22177061${suffix}`, name: `Parent Bloc2-${suffix}`, role: "RESIDENT" },
  });
  const vigile = await db.user.create({
    data: { phone: `+22177062${suffix}`, name: `Vigile Bloc2-${suffix}`, role: "RESIDENT" },
  });

  // Horaires calibrés sur l'heure Dakar du test (début 21h00) — la tolérance
  // et la fermeture sont modifiées entre les phases par le script de test.
  const org = await db.organisation.create({
    data: {
      name: `École Bloc2 ${suffix}`,
      type: "SCHOOL",
      neighborhood: "Ouakam",
      config: JSON.stringify({
        horaires: {
          debutClasseHour: 21,
          debutClasseMinute: 0,
          finClasseHour: 23,
          finClasseMinute: 0,
          toleranceRetardMin: 120,
        },
        alertes: { nonArriveHour: 22, nonArriveMinute: 0 },
        theme: { primary: "#065f46" },
      }),
    },
  });
  const annee = await db.anneeScolaire.create({
    data: { organisationId: org.id, label: "2026-2027", isActive: true },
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
      name: "CM2-A",
      details: JSON.stringify({ niveau: "CM2", sortieMode: "TUTEUR_REQUIS" }),
    },
  });
  const classeAuto = await db.unite.create({
    data: {
      organisationId: org.id,
      type: "CLASSE",
      name: "CM2-B",
      details: JSON.stringify({ niveau: "CM2", sortieMode: "AUTONOME" }),
    },
  });

  // Élève A — fille, sortie avec tuteur obligatoire, 2 tuteurs (le père a un compte)
  const eleveA = await db.eleve.create({
    data: {
      organisationId: org.id,
      classeId: classe.id,
      anneeScolaireId: annee.id,
      firstName: "Awa",
      lastName: "Diop",
      sexe: "F",
      matricule: "MAT-001",
      carteCode: `ELV-${code6()}`,
      tuteurs: {
        create: [
          {
            name: "Astou Diop",
            phone: `+22177063${suffix}`,
            relation: "MERE",
            photoUrl: "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#f59e0b"/><text x="40" y="48" font-size="28" text-anchor="middle" fill="#fff">AD</text></svg>').toString("base64"),
            isPrimary: true,
            peutRecuperer: true,
          },
          {
            name: "Moussa Diop",
            phone: parent.phone,
            relation: "PERE",
            photoUrl: "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#0ea5e9"/><text x="40" y="48" font-size="28" text-anchor="middle" fill="#fff">MD</text></svg>').toString("base64"),
            isPrimary: false,
            peutRecuperer: true,
            userId: parent.id,
          },
        ],
      },
    },
    include: { tuteurs: true },
  });

  // Personne autorisée (tante) pour l'élève A
  const tante = await db.personneAutorisee.create({
    data: {
      eleveId: eleveA.id,
      name: "Ndeye Sarr",
      relation: "TANTE",
      phone: `+22177064${suffix}`,
      photoUrl: "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#a855f7"/><text x="40" y="48" font-size="28" text-anchor="middle" fill="#fff">NS</text></svg>').toString("base64"),
    },
  });

  // Élève B — garçon, classe autonome
  const eleveB = await db.eleve.create({
    data: {
      organisationId: org.id,
      classeId: classeAuto.id,
      anneeScolaireId: annee.id,
      firstName: "Modou",
      lastName: "Fall",
      sexe: "M",
      matricule: "MAT-002",
      carteCode: `ELV-${code6()}`,
      tuteurs: {
        create: {
          name: "Bineta Fall",
          phone: `+22177065${suffix}`,
          relation: "MERE",
          photoUrl: "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#10b981"/><text x="40" y="48" font-size="28" text-anchor="middle" fill="#fff">BF</text></svg>').toString("base64"),
          isPrimary: true,
        },
      },
    },
  });

  // Abonnement cantine mensuel pour l'élève A (B et C sans)
  await db.abonnementCantine.create({
    data: { eleveId: eleveA.id, type: "MENSUEL", mois: new Date().toISOString().slice(0, 7) },
  });

  // Bus + affectation élève A
  const bus = await db.bus.create({ data: { organisationId: org.id, name: "Bus 1" } });
  await db.affectationBus.create({
    data: { eleveId: eleveA.id, busId: bus.id, arret: "Ouakam Carmes" },
  });

  // Sessions (cookies) pour les 3 comptes
  const tD = randomBytes(24).toString("hex");
  const tP = randomBytes(24).toString("hex");
  const tV = randomBytes(24).toString("hex");
  await db.session.createMany({
    data: [
      { token: tD, userId: directeur.id, expiresAt: new Date(Date.now() + 86_400_000) },
      { token: tP, userId: parent.id, expiresAt: new Date(Date.now() + 86_400_000) },
      { token: tV, userId: vigile.id, expiresAt: new Date(Date.now() + 86_400_000) },
    ],
  });

  const state = {
    suffix,
    orgId: org.id,
    orgName: org.name,
    directeurCookie: tD,
    parentCookie: tP,
    vigileCookie: tV,
    parentUserId: parent.id,
    vigileUserId: vigile.id,
    classeId: classe.id,
    classeAutoId: classeAuto.id,
    eleveAId: eleveA.id,
    eleveACode: eleveA.carteCode,
    eleveBId: eleveB.id,
    eleveBCode: eleveB.carteCode,
    tuteurMamanId: eleveA.tuteurs.find((t) => !t.userId)?.id,
    tuteurPapaId: eleveA.tuteurs.find((t) => Boolean(t.userId))?.id,
    tanteId: tante.id,
    busId: bus.id,
  };
  writeFileSync("/tmp/vigile-test.json", JSON.stringify(state, null, 2));
  console.log(JSON.stringify(state, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
