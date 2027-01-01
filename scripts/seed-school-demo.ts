// ─────────────────────────────────────────────────────────────
// SEED — École de démonstration complète (jetable).
// Usage : bun run scripts/seed-school-demo.ts [--fermeture]
//   --fermeture : les vacances de Noël couvrent AUJOURD'HUI (2 jan) →
//                 tous les écrans affichent « École fermée » (aucun absent).
//   défaut      : vacances terminées hier → journée d'école NORMALE avec
//                 scans du matin, déclarations avec vocal + justificatif photo.
// Crée : École Al Azhar (CI1 nommée CP A / CE1 B / CM2 A via seedDemoEcole),
// directeur, vigile, parent démo, 90 élèves, 3 semaines d'historique,
// sessions de test (cookies) → /tmp/school-demo.json.
// ─────────────────────────────────────────────────────────────
import { execSync } from "child_process";
import { writeFileSync, existsSync, mkdirSync, readFileSync } from "fs";
import { randomBytes } from "crypto";
import { PrismaClient } from "@prisma/client";
import { seedDemoEcole } from "../src/core/demo-school";
import { appendScan, rebuildScanChain } from "../src/core/scan-journal";
import { hashPassword } from "../src/lib/passwords";

const db = new PrismaClient();
const FERMETURE = process.argv.includes("--fermeture");

const ORG_NAME = "École Al Azhar";
const SESSION_COOKIE = "smartone_session";

function token(): string {
  return randomBytes(32).toString("hex");
}

async function cleanLeftovers() {
  const orgs = await db.organisation.findMany({ where: { name: ORG_NAME }, select: { id: true } });
  for (const org of orgs) {
    const eleves = await db.eleve.findMany({ where: { organisationId: org.id }, select: { id: true } });
    await db.scans.deleteMany({ where: { organisationId: org.id } });
    await db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.alerteNonArrive.deleteMany({ where: { organisationId: org.id } });
    await db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.affectationBus.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.tuteur.deleteMany({ where: { eleveId: { in: eleves.map((e) => e.id) } } });
    await db.eleve.deleteMany({ where: { organisationId: org.id } });
    await db.bus.deleteMany({ where: { organisationId: org.id } });
    await db.jourFermeture.deleteMany({ where: { organisationId: org.id } });
    await db.unite.deleteMany({ where: { organisationId: org.id } });
    await db.anneeScolaire.deleteMany({ where: { organisationId: org.id } });
    await db.messagesVocaux.deleteMany({ where: { organisationId: org.id } });
    await db.sweepState.deleteMany({ where: { key: { startsWith: `school-nonarrive-${org.id}` } } });
    await db.sweepState.deleteMany({ where: { key: { startsWith: `school-fermeture-veille-${org.id}` } } });
    await db.membreOrganisation.deleteMany({ where: { organisationId: org.id } });
    await db.organisation.delete({ where: { id: org.id } });
  }
}

async function main() {
  await cleanLeftovers();

  const directeur = await db.user.upsert({
    where: { phone: "+221771351300" },
    update: { name: "M. Ndoye (directeur)", email: "directeur.alazhar@smart-one.pro" },
    create: {
      phone: "+221771351300",
      name: "M. Ndoye (directeur)",
      email: "directeur.alazhar@smart-one.pro",
      passwordHash: await hashPassword("Ecole2026!"),
      role: "RESIDENT",
      isVerified: true,
    },
  });
  const vigile = await db.user.upsert({
    where: { phone: "+221771351301" },
    update: { name: "Vigile Al Azhar" },
    create: {
      phone: "+221771351301",
      name: "Vigile Al Azhar",
      passwordHash: await hashPassword("Vigile2026!"),
      role: "RESIDENT",
      isVerified: true,
    },
  });

  const org = await db.organisation.create({
    data: {
      name: ORG_NAME,
      type: "SCHOOL",
      neighborhood: "Point E",
      address: "Corniche des Ambassadeurs, Dakar",
      // Logo : SVG en dataURL (même pattern que les champs logo de la plateforme)
      logo:
        "data:image/svg+xml;base64," +
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" rx="40" fill="#065f46"/><circle cx="128" cy="86" r="42" fill="#fbbf24"/><path d="M46 208c14-44 46-62 82-62s68 18 82 62z" fill="#ecfdf5"/><text x="128" y="240" font-size="26" font-family="Arial" font-weight="bold" fill="#ecfdf5" text-anchor="middle">AL AZHAR</text></svg>`
        ).toString("base64"),
      config: JSON.stringify({
        horaires: { debutClasseHour: 8, debutClasseMinute: 0, finClasseHour: 17, finClasseMinute: 0, toleranceRetardMin: 15 },
        horairesEcole: {
          delaiBasculeMin: 30,
          jours: {
            "1": { ouvert: true, ouverture: "08:00", fermeture: "17:00" },
            "2": { ouvert: true, ouverture: "08:00", fermeture: "17:00" },
            "3": { ouvert: true, ouverture: "08:00", fermeture: "17:00" },
            "4": { ouvert: true, ouverture: "08:00", fermeture: "17:00" },
            "5": { ouvert: true, ouverture: "08:00", fermeture: "17:00" },
            "6": { ouvert: true, ouverture: "08:00", fermeture: "12:00" },
            "7": { ouvert: false },
          },
        },
        alertes: { nonArriveToleranceMin: 15 },
        contact: { phone: "+221771351354" },
        theme: { primary: "#065f46" },
        sortieAutonomeMinAge: 15,
      }),
    },
  });

  await db.anneeScolaire.create({ data: { organisationId: org.id, label: "2026-2027", isActive: true } });
  await db.membreOrganisation.createMany({
    data: [
      { organisationId: org.id, userId: directeur.id, role: "DIRECTEUR", status: "ACTIVE" },
      { organisationId: org.id, userId: vigile.id, role: "GARDIEN", status: "ACTIVE" },
    ],
  });

  // Classes de base (seedDemoEcole les renomme/utilise : CP A, CE1 B, CM2 A)
  const classesDemo = ["CP A", "CE1 B", "CM2 A"];
  const classeIds: string[] = [];
  for (const name of classesDemo) {
    const c = await db.unite.create({
      data: {
        organisationId: org.id,
        type: "CLASSE",
        name,
        details: JSON.stringify({ niveau: name.split(" ")[0], sortieMode: "TUTEUR_REQUIS" }),
      },
    });
    classeIds.push(c.id);
  }

  // Données démo : 30 élèves/classe, 3 semaines d'historique, tuteurs,
  // cantine, bus, fériés préchargés.
  const demo = await seedDemoEcole(org.id, directeur.id);
  console.log("seedDemoEcole:", JSON.stringify(demo));

  // ── Calendrier des fermetures : vacances de Noël + Tabaski (confirmée) ──
  const today = new Date().toISOString().slice(0, 10);
  if (FERMETURE) {
    // Les vacances couvrent AUJOURD'HUI → tous les écrans « École fermée ».
    await db.jourFermeture.create({
      data: { organisationId: org.id, type: "VACANCES", label: "Vacances de Noël", startDate: "2026-12-20", endDate: "2027-01-02", createdByUserId: directeur.id },
    });
  } else {
    // Les vacances se terminent hier → journée d'école normale aujourd'hui.
    await db.jourFermeture.create({
      data: { organisationId: org.id, type: "VACANCES", label: "Vacances de Noël", startDate: "2026-12-20", endDate: "2027-01-01", createdByUserId: directeur.id },
    });
  }
  await db.jourFermeture.create({
    data: { organisationId: org.id, type: "RELIGIEUX", label: "Tabaski", startDate: "2027-05-27", endDate: "2027-05-28", createdByUserId: directeur.id },
  });

  // ── Mode journée normale : scans du matin (journal infalsifiable) ──
  if (!FERMETURE) {
    const eleves = await db.eleve.findMany({
      where: { organisationId: org.id, statut: "ACTIF" },
      select: { id: true, firstName: true, lastName: true, classeId: true },
    });
    const day0 = new Date(`${today}T00:00:00.000Z`);
    let created = 0;
    for (const e of eleves) {
      const tirage = Math.random();
      if (tirage < 0.1) continue; // 10 % pas encore arrivés (absents du jour)
      const retard = tirage >= 0.1 && tirage < 0.17;
      const hh = retard ? 8 : 7;
      const mm = retard ? 26 : 30 + Math.floor(Math.random() * 25);
      const entryAt = new Date(day0.getTime() + (hh * 60 + mm) * 60000);
      // appendScan : le scan du jour s'insère dans la CHAÎNE scellée du journal
      // infalsifiable (jamais db.scans.create direct — casserait le hash).
      await appendScan({
        organisationId: org.id,
        uniteId: e.classeId,
        sujetType: "ELEVE",
        sujetId: e.id,
        personName: `${e.firstName} ${e.lastName}`,
        direction: "ENTRY",
        method: "QR_STATIQUE",
        result: "ACCEPTED",
        serverTime: entryAt,
        scannerName: "Vigile Al Azhar",
      }).catch(() => undefined);
      created++;
      if (Math.random() < 0.55) {
        await appendScan({
          organisationId: org.id,
          uniteId: e.classeId,
          sujetType: "ELEVE",
          sujetId: e.id,
          personName: `${e.firstName} ${e.lastName}`,
          direction: "CANTINE",
          method: "QR_STATIQUE",
          result: "ACCEPTED",
          serverTime: new Date(day0.getTime() + (12 * 60 + 20 + Math.floor(Math.random() * 30)) * 60000),
          scannerName: "Cantine Al Azhar",
        }).catch(() => undefined);
      }
    }
    console.log(`Scans du jour créés : ${created} entrées`);
    // Recalcule la chaîne : les scans du jour (horodatés ce matin) s'intercalent
    // avant les lignes déjà présentes → « Chaîne vérifiée » dans le dashboard.
    await rebuildScanChain(org.id);

    // ── Déclarations pour DEMAIN avec vocal + justificatif photo ──
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const fatou = eleves.find((e) => e.firstName === "Fatou");
    const awa = eleves.find((e) => e.firstName === "Awa" && e.id !== fatou?.id);
    mkdirSync("db/audio", { recursive: true });

    // Vocal démo : 3 s de parole synthétique (ffmpeg, opus/webm)
    const vocalFile = "db/audio/audio-demo-declaration.webm";
    if (!existsSync(vocalFile)) {
      try {
        execSync(
          `ffmpeg -y -f lavfi -i "sine=frequency=440:duration=3" -c:a libopus -b:a 24k "${vocalFile}" -loglevel error`
        );
      } catch {
        writeFileSync(vocalFile, Buffer.from("demo-audio"));
      }
    }
    const vocalUrl = `/api/audio/audio-demo-declaration.webm`;

    // Justificatif photo : petit JPEG généré via ffmpeg
    const photoFile = "/tmp/justificatif-demo.jpg";
    try {
      execSync(`ffmpeg -y -f lavfi -i "color=c=0xf5f5f4:s=320x200:d=1" -vf "drawtext=text='Ordonnance - Dr Fall':fontcolor=0x065f46:fontsize=20:x=(w-text_w)/2:y=(h-text_h)/2" -frames:v 1 -q:v 5 "${photoFile}" -loglevel error`);
    } catch {
      /* le thumbnail restera simplement vide si ffmpeg échoue */
    }

    if (fatou) {
      await db.declarationAbsence.upsert({
        where: { eleveId_date: { eleveId: fatou.id, date: tomorrow } },
        create: {
          eleveId: fatou.id,
          date: tomorrow,
          motif: "MALADE",
          commentaire: "Température élevée ce matin, médecin à 9h.",
          declaredByUserId: null,
          audioUrl: vocalUrl,
          photoUrl: existsSync(photoFile) ? `data:image/jpeg;base64,${readFileSync(photoFile).toString("base64")}` : null,
          createdAt: new Date(`${today}T06:12:00.000Z`),
          vueAt: new Date(`${today}T07:05:00.000Z`),
        },
        update: {},
      });
      console.log(`Déclaration démo créée pour ${fatou.firstName} le ${tomorrow} (vocal + photo)`);
    }
    if (awa) {
      await db.declarationAbsence.upsert({
        where: { eleveId_date: { eleveId: awa.id, date: tomorrow } },
        create: {
          eleveId: awa.id,
          date: tomorrow,
          motif: "RDV_MEDICAL",
          commentaire: null,
          declaredByUserId: null,
          createdAt: new Date(`${today}T06:40:00.000Z`),
        },
        update: {},
      });
      console.log(`Déclaration démo créée pour ${awa.firstName} le ${tomorrow}`);
    }
  }

  // ── Sessions de test (cookies) ──
  const tDir = token();
  const tVig = token();
  await db.session.createMany({
    data: [
      { token: tDir, userId: directeur.id, expiresAt: new Date(Date.now() + 3 * 86_400_000) },
      { token: tVig, userId: vigile.id, expiresAt: new Date(Date.now() + 3 * 86_400_000) },
    ],
  });

  // Parent démo (créé par seedDemoEcole : +221771234999)
  const parent = await db.user.findUnique({ where: { phone: "+221771234999" }, select: { id: true } });
  let tParent: string | null = null;
  if (parent) {
    tParent = token();
    await db.session.create({ data: { token: tParent, userId: parent.id, expiresAt: new Date(Date.now() + 3 * 86_400_000) } });
  }

  const state = {
    mode: FERMETURE ? "fermeture" : "normal",
    orgId: org.id,
    directeurCookie: tDir,
    vigileCookie: tVig,
    parentCookie: tParent,
    classeIds,
    eleves: await db.eleve.count({ where: { organisationId: org.id } }),
  };
  writeFileSync("/tmp/school-demo.json", JSON.stringify(state, null, 2));
  console.log(JSON.stringify(state, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
