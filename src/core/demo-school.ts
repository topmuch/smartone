// ─────────────────────────────────────────────────────────────
// CORE — Données de démonstration réalistes pour une école :
// classes CP A / CE1 B / CM2 A (jamais C1), ~30 élèves par classe avec
// noms sénégalais, présents / retardataires / absents déclarés / non
// déclarés, historique de 3 semaines dans le journal infalsifiable,
// tuteurs (dont un parent démo « Fatou »), cantine, bus, déclarations.
// Idempotent : renomme les classes génériques existantes, complète les
// élèves manquants, ajoute l'historique des jours ouvrés non scannés.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { appendScan, rebuildScanChain } from "@/core/scan-journal";
import { generateUniqueCarteCode, dakarDateStr } from "@/core/school";
import { hashPassword } from "@/lib/passwords";
import { seedFermeturesFeries } from "@/core/cameleon";

const PRENOMS_F = ["Fatou", "Awa", "Ndèye", "Mariama", "Sokhna", "Khady", "Rokhaya", "Adja", "Coumba", "Aïda", "Maguette", "Bineta", "Aïssatou", "Maimouna", "Dieynaba", "Yacine", "Zeinab", "Salimata"];
const PRENOMS_M = ["Cheikh", "Moussa", "Ousmane", "Ibrahima", "Abdou", "Serigne", "Modou", "Babacar", "Mor", "Pape", "Assane", "Lamine", "Souleymane", "Omar", "Mouhamed", "Ismaila", "Demba", "Samba"];
const NOMS = ["Diop", "Ndiaye", "Fall", "Sow", "Ba", "Sy", "Gueye", "Faye", "Diagne", "Mbaye", "Cissé", "Sarr", "Kane", "Thiam", "Wade", "Touré", "Camara", "Sène", "Diallo", "Niang", "Gaye", "Seck", "Ndoye", "Samb", "Deme", "Coly", "Badji", "Mané"];

function randInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T {
  return arr[randInt(0, arr.length - 1)] as T;
}
function addDays(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}
function dayOfWeekIso(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export type DemoResult = {
  classes: { name: string; eleves: number }[];
  elevesCreated: number;
  scansCreated: number;
  declarationsCreated: number;
  joursHistoire: number;
};

const CLASSES_DEMO = ["CP A", "CE1 B", "CM2 A"];

export async function seedDemoEcole(organisationId: string, userId: string): Promise<DemoResult> {
  const org = await db.organisation.findUnique({ where: { id: organisationId }, select: { id: true, name: true, config: true } });
  if (!org) throw new Error("École introuvable");

  // 1) Classes réalistes : renomme les classes génériques (C1, Classe 1…) sinon crée.
  const classesExistantes = await db.unite.findMany({
    where: { organisationId, type: "CLASSE", active: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  const classeIds: string[] = [];
  for (let i = 0; i < CLASSES_DEMO.length; i++) {
    const target = CLASSES_DEMO[i]!;
    const existante = classesExistantes[i];
    if (existante) {
      if (existante.name !== target) {
        await db.unite.update({ where: { id: existante.id }, data: { name: target } });
      }
      classeIds.push(existante.id);
    } else {
      const created = await db.unite.create({
        data: { organisationId, name: target, type: "CLASSE", active: true },
        select: { id: true },
      });
      classeIds.push(created.id);
    }
  }

  // 2) Élèves : complète jusqu'à ~30 par classe.
  let elevesCreated = 0;
  const elevesParClasse: { id: string; classeId: string; firstName: string; lastName: string; sexe: string; photoUrl: string | null }[] = [];
  for (const classeId of classeIds) {
    const actuels = await db.eleve.findMany({
      where: { classeId, statut: "ACTIF" },
      select: { id: true, firstName: true, lastName: true, sexe: true, photoUrl: true },
    });
    elevesParClasse.push(...actuels.map((e) => ({ ...e, classeId })));
    const manquants = 30 - actuels.length;
    for (let k = 0; k < manquants; k++) {
      const sexe = Math.random() < 0.5 ? "F" : "M";
      const prenom = sexe === "F" ? pick(PRENOMS_F) : pick(PRENOMS_M);
      const nom = pick(NOMS);
      const carteCode = await generateUniqueCarteCode();
      const eleve = await db.eleve.create({
        data: {
          organisationId,
          classeId,
          firstName: prenom,
          lastName: nom,
          sexe,
          carteCode,
          allergies: Math.random() < 0.08 ? pick(["Arachide (grave)", "Fruits de mer", "Lait — intolerance sévère", "Œuf"]) : null,
        },
        select: { id: true, firstName: true, lastName: true, sexe: true, photoUrl: true },
      });
      elevesParClasse.push({ ...eleve, classeId });
      elevesCreated += 1;
    }
  }

  // 3) Tuteurs pour chaque élève sans tuteur (mère, parfois père) + un parent
  //    démo avec compte PWA attaché à la première Fatou.
  for (const eleve of elevesParClasse) {
    const existants = await db.tuteur.count({ where: { eleveId: eleve.id } });
    if (existants === 0) {
      const merePhone = `+22177${String(randInt(1000000, 9999999))}`;
      await db.tuteur.create({
        data: {
          eleveId: eleve.id,
          name: `Mère de ${eleve.firstName}`,
          phone: merePhone,
          relation: "MERE",
          photoUrl: "",
          isPrimary: true,
          urgenceContact: Math.random() < 0.7,
        },
      });
      if (Math.random() < 0.6) {
        await db.tuteur.create({
          data: {
            eleveId: eleve.id,
            name: `Père de ${eleve.firstName}`,
            phone: `+22178${String(randInt(1000000, 9999999))}`,
            relation: "PERE",
            photoUrl: "",
          },
        });
      }
    }
  }

  // 4) Parent démo : compte PWA DÉDIÉ (téléphone unique, jamais un compte
  //    existant) rattaché à une élève « Fatou » (ou la 1re fille).
  const fatou = elevesParClasse.find((e) => e.firstName === "Fatou" && e.sexe === "F") ?? elevesParClasse.find((e) => e.sexe === "F");
  if (fatou) {
    const demoParent = await db.user.upsert({
      where: { phone: "+221771234999" },
      update: { name: "Aïssatou Ba (mère de Fatou)", email: "demo.parent@smart-one.pro", isVerified: true },
      create: {
        phone: "+221771234999",
        name: "Aïssatou Ba (mère de Fatou)",
        email: "demo.parent@smart-one.pro",
        passwordHash: await hashPassword("Demo2026!"),
        role: "RESIDENT",
        isVerified: true,
      },
      select: { id: true },
    });
    // La mère démo : tuteur primaire, autorisé caméléon, alertes reçues.
    const existant = await db.tuteur.findFirst({ where: { eleveId: fatou.id, userId: demoParent.id }, select: { id: true } });
    if (!existant) {
      await db.tuteur.updateMany({ where: { eleveId: fatou.id, userId: demoParent.id }, data: { userId: null } });
      await db.tuteur.updateMany({ where: { eleveId: fatou.id }, data: { isPrimary: false } });
      const old = await db.tuteur.findFirst({ where: { eleveId: fatou.id, relation: "MERE" }, select: { id: true } });
      if (old) {
        await db.tuteur.update({ where: { id: old.id }, data: { userId: demoParent.id, name: "Aïssatou Ba", phone: "+221771234999", isPrimary: true, urgenceContact: true } });
      } else {
        await db.tuteur.create({
          data: { eleveId: fatou.id, userId: demoParent.id, name: "Aïssatou Ba", phone: "+221771234999", relation: "MERE", photoUrl: "", isPrimary: true, urgenceContact: true },
        });
      }
    }
    const membre = await db.membreOrganisation.findUnique({
      where: { organisationId_userId: { organisationId, userId: demoParent.id } },
      select: { id: true },
    });
    if (!membre) {
      await db.membreOrganisation.create({ data: { organisationId, userId: demoParent.id, role: "PARENT", status: "ACTIVE" } });
    }
  }

  // 5) Historique de 3 semaines (15 jours ouvrés passés) dans le journal
  //    infalsifiable : présents (85 %), retardataires (7 %), absents non
  //    déclarés (4 %), absents déclarés (4 %). Sorties à 17h ± variabilité.
  const today = dakarDateStr();
  let scansCreated = 0;
  let declarationsCreated = 0;
  let joursHistoire = 0;
  const dejavu = new Set<string>();
  const existingDeclarations = await db.declarationAbsence.findMany({
    where: { eleve: { organisationId }, date: { gte: addDays(today, -21) } },
    select: { eleveId: true, date: true },
  });
  for (const d of existingDeclarations) dejavu.add(`${d.eleveId}|${d.date}`);
  const existingScanDays = await db.scans.findMany({
    where: { organisationId, sujetType: "ELEVE", serverTime: { gte: new Date(`${addDays(today, -21)}T00:00:00.000Z`) } },
    select: { sujetId: true, serverTime: true },
  });
  for (const s of existingScanDays) dejavu.add(`SCAN|${s.sujetId}|${s.serverTime.toISOString().slice(0, 10)}`);

  for (let offset = 15; offset >= 1; offset--) {
    const date = addDays(today, -offset);
    const dow = dayOfWeekIso(date);
    if (dow >= 6) continue; // samedi / dimanche : pas d'école
    joursHistoire += 1;
    for (const eleve of elevesParClasse) {
      const keyScan = `SCAN|${eleve.id}|${date}`;
      if (dejavu.has(keyScan)) continue;
      const tirage = Math.random();
      const day = new Date(`${date}T00:00:00.000Z`);

      if (tirage < 0.04) {
        // Absence DÉCLARÉE par la mère à ~6h12, vue par l'école à ~7h05.
        const declDate = `${date}T06:12:00.000Z`;
        if (!dejavu.has(`${eleve.id}|${date}`)) {
          const motif = pick(["MALADE", "RDV_MEDICAL", "RAISON_FAMILIALE"]);
          await db.declarationAbsence.upsert({
            where: { eleveId_date: { eleveId: eleve.id, date } },
            create: { eleveId: eleve.id, date, motif, commentaire: null, declaredByUserId: null, createdAt: declDate, vueAt: new Date(`${date}T07:05:00.000Z`) },
            update: {},
          });
          // declaredByUserId est une relation User — on la laisse null en démo.
          dejavu.add(`${eleve.id}|${date}`);
          declarationsCreated += 1;
        }
        continue;
      }
      if (tirage < 0.08) {
        // Absent non déclaré : aucun scan (l'alerte du jour a été levée ensuite).
        continue;
      }
      const retard = tirage < 0.15;
      const entryHour = retard ? 8 : 7;
      const entryMin = retard ? randInt(16, 45) : randInt(38, 58);
      const entryAt = new Date(day.getTime() + entryHour * 3600_000 + entryMin * 60_000);
      await appendScan({
        organisationId,
        uniteId: eleve.classeId,
        direction: "ENTRY",
        sujetType: "ELEVE",
        sujetId: eleve.id,
        personName: `${eleve.firstName} ${eleve.lastName}`,
        method: "QR_STATIQUE",
        result: "ACCEPTED",
        scannerName: "Vigile (démo)",
        serverTime: entryAt,
      }).catch(() => undefined);
      scansCreated += 1;
      if (Math.random() < 0.9) {
        const sortieAt = new Date(day.getTime() + 17 * 3600_000 + randInt(0, 25) * 60_000);
        await appendScan({
          organisationId,
          uniteId: eleve.classeId,
          direction: "EXIT",
          sujetType: "ELEVE",
          sujetId: eleve.id,
          personName: `${eleve.firstName} ${eleve.lastName}`,
          method: "QR_STATIQUE",
          result: "ACCEPTED",
          scannerName: "Vigile (démo)",
          serverTime: sortieAt,
        }).catch(() => undefined);
        scansCreated += 1;
      }
      if (Math.random() < 0.5) {
        const cantineAt = new Date(day.getTime() + 12 * 3600_000 + randInt(15, 45) * 60_000);
        await appendScan({
          organisationId,
          uniteId: eleve.classeId,
          direction: "CANTINE",
          sujetType: "ELEVE",
          sujetId: eleve.id,
          personName: `${eleve.firstName} ${eleve.lastName}`,
          method: "QR_STATIQUE",
          result: "ACCEPTED",
          scannerName: "Cantine (démo)",
          serverTime: cantineAt,
        }).catch(() => undefined);
        scansCreated += 1;
      }
    }
  }

  // 6) Cantine : abonnements pour ~60 % des élèves ; Bus : 1 bus + affectations.
  for (const eleve of elevesParClasse) {
    const abo = await db.abonnementCantine.findFirst({ where: { eleveId: eleve.id, statut: "ACTIVE" }, select: { id: true } });
    if (!abo && Math.random() < 0.6) {
      await db.abonnementCantine.create({ data: { eleveId: eleve.id, type: "MENSUEL", mois: today.slice(0, 7), statut: "ACTIVE" } });
    }
  }
  let bus = await db.bus.findFirst({ where: { organisationId }, select: { id: true, name: true } });
  if (!bus) {
    bus = await db.bus.create({ data: { organisationId, name: "Bus A — Point E", chauffeur: "M. Fall", phone: "+221776550000" }, select: { id: true, name: true } });
  }
  for (const eleve of elevesParClasse.slice(0, 20)) {
    const aff = await db.affectationBus.findFirst({ where: { eleveId: eleve.id }, select: { id: true } });
    if (!aff) {
      await db.affectationBus.create({ data: { busId: bus.id, eleveId: eleve.id, arret: pick(["Fann", "Point E", "Cheikh Anta", "Liberté 6"]) } });
    }
  }

  // 7) Fériés du Sénégal préchargés + vacances de Noël (20 déc → 2 jan) :
  //    aucun élève attendu pendant les vacances (ex : un 31 décembre).
  await seedFermeturesFeries(organisationId, userId);
  const annee = Number(today.slice(0, 4));
  const anneeSuiv = annee + 1;
  const vacances = [
    { label: "Vacances de Noël", du: `${annee - 1}-12-20`, au: `${annee}-01-02` },
    { label: "Vacances de Noël", du: `${annee}-12-20`, au: `${anneeSuiv}-01-02` },
  ];
  for (const v of vacances) {
    const exists = await db.jourFermeture.findFirst({
      where: { organisationId, label: v.label, startDate: v.du },
      select: { id: true },
    });
    if (!exists) {
      await db.jourFermeture.create({
        data: { organisationId, type: "VACANCES", label: v.label, startDate: v.du, endDate: v.au, createdByUserId: userId },
      });
    }
  }

  // 8) Reconstruit la chaîne de hash : les scans démo horodatés dans le passé
  //    s'intercalent avant les lignes réelles du jour — le recalcul final
  //    garantit un journal « chaîne vérifiée » dans l'ordre d'affichage.
  await rebuildScanChain(organisationId);

  return {
    classes: classeIds.map((id) => ({ id, name: CLASSES_DEMO[classeIds.indexOf(id)] ?? "classe", eleves: elevesParClasse.filter((e) => e.classeId === id).length })),
    elevesCreated,
    scansCreated,
    declarationsCreated,
    joursHistoire,
  };
}
