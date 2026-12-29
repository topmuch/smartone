/**
 * Seed SmartOne — données réelles de démonstration (Dakar : Almadies, Ngor, Mermoz, Fann).
 * Exécution : bunx tsx prisma/seed.ts
 */
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "crypto";
import { hash } from "bcryptjs";

const db = new PrismaClient();

// Identifiants de démonstration affichés sur l'écran de connexion.
// Hors démo, chaque habitant définit son email + mot de passe dans son profil.
const DEMO_ROUNDS = 10;
async function demoUser(data: {
  phone: string;
  name: string;
  email?: string;
  role: string;
  residenceId?: string;
  isVerified?: boolean;
  password?: string;
  civility?: string;
}) {
  const { password, ...base } = data;
  return db.user.create({
    data: {
      ...base,
      ...(password ? { passwordHash: await hash(password, DEMO_ROUNDS) } : {}),
    },
  });
}

function atTime(base: Date, hours: number, minutes = 0) {
  const d = new Date(base);
  d.setHours(hours, minutes, 0, 0);
  return d;
}
function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}
function daysAhead(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}
function invCode() {
  return `INV-${randomBytes(3).toString("hex").toUpperCase()}`;
}
function houseCode() {
  return `MAISON-${randomBytes(3).toString("hex").toUpperCase()}`;
}

async function main() {
  console.log("Nettoyage…");
  await db.notification.deleteMany();
  await db.scan.deleteMany();
  await db.shoppingItem.deleteMany();
  await db.payment.deleteMany();
  await db.commandeLigne.deleteMany();
  await db.commande.deleteMany();
  await db.commandeRecurrente.deleteMany();
  await db.produit.deleteMany();
  await db.etatDesLieux.deleteMany();
  await db.sejour.deleteMany();
  await db.evenementInscription.deleteMany();
  await db.evenement.deleteMany();
  await db.sondageVote.deleteMany();
  await db.sondage.deleteMany();
  await db.groupeMembre.deleteMany();
  await db.groupe.deleteMany();
  await db.vehicule.deleteMany();
  await db.securiteEvenement.deleteMany();
  await db.maisonEvenement.deleteMany();
  await db.maisonDevice.deleteMany();
  await db.boutique.deleteMany();
  await db.assistantMessage.deleteMany();
  await db.invitation.deleteMany();
  await db.reservationScan.deleteMany();
  await db.reservation.deleteMany();
  await db.staffHoraire.deleteMany();
  await db.staffAssignment.deleteMany();
  await db.staffMember.deleteMany();
  await db.coursAvis.deleteMany();
  await db.coursReservation.deleteMany();
  await db.coursPack.deleteMany();
  await db.coursPrestataire.deleteMany();
  await db.conciergerieMessage.deleteMany();
  await db.conciergerieDemande.deleteMany();
  await db.sosAlerte.deleteMany();
  await db.facture.deleteMany();
  await db.classified.deleteMany();
  await db.logementMember.deleteMany();
  await db.report.deleteMany();
  await db.announcement.deleteMany();
  await db.service.deleteMany();
  await db.otpCode.deleteMany();
  await db.session.deleteMany();
  await db.subscription.deleteMany();
  await db.setting.deleteMany();
  await db.espace.deleteMany();
  await db.logement.deleteMany();
  await db.user.deleteMany();
  await db.residence.deleteMany();

  console.log("Résidences…");
  const almadies = await db.residence.create({
    data: {
      name: "Résidence Les Almadies",
      neighborhood: "Almadies",
      address: "Route des Almadies, face École Internationale, Dakar",
      joinCode: "ALMADIES01",
    },
  });
  const ngor = await db.residence.create({
    data: {
      name: "Teranga Ngor Resort",
      neighborhood: "Ngor",
      address: "Route de Ngor Almadies, lot 45, Dakar",
      joinCode: "NGOR02",
    },
  });

  console.log("Logements…");
  const villa12 = await db.logement.create({
    data: {
      residenceId: almadies.id, name: "Villa 12", type: "VILLA", qrHouseCode: houseCode(),
      address: "Villa 12, allée des Baobabs, Almadies",
      ownerName: "Awa Ndiaye", ownerPhone: "+221776000000", ownerEmail: "resident@smartone.pro",
    },
  });
  const villa7 = await db.logement.create({
    data: {
      residenceId: almadies.id, name: "Villa 7", type: "VILLA", qrHouseCode: houseCode(),
      address: "Villa 7, allée des Baobabs, Almadies",
      ownerName: "Karim Diallo", ownerPhone: "+221777000000", ownerEmail: "karim.diallo@smartone.pro",
    },
  });
  const villa21 = await db.logement.create({
    data: {
      residenceId: almadies.id, name: "Villa 21", type: "VILLA", qrHouseCode: houseCode(),
      address: "Villa 21, impasse des Flamants, Almadies",
      ownerName: "Sophie Martin", ownerPhone: "+221776500000", ownerEmail: "sophie.martin@smartone.pro",
    },
  });
  const aptA3 = await db.logement.create({
    data: {
      residenceId: almadies.id, name: "Appartement A3", type: "APPARTEMENT", qrHouseCode: houseCode(),
      address: "Résidence Almadies 2000, bâtiment A, appartement 3",
      ownerName: "Moussa Sarr", ownerPhone: "+221779000000", ownerEmail: "moussa.sarr@smartone.pro",
    },
  });
  const villaAlba = await db.logement.create({
    data: {
      residenceId: ngor.id, name: "Villa Alba", type: "VILLA", qrHouseCode: houseCode(),
      address: "Villa Alba, route de Ngor, lot 12",
      ownerName: "Alioune Badara", ownerPhone: "+221778000000", ownerEmail: "alioune.badara@smartone.pro",
    },
  });
  await db.logement.create({
    data: {
      residenceId: ngor.id, name: "Appartement B2", type: "APPARTEMENT", qrHouseCode: houseCode(),
      address: "Résidence Ngor Les Pins, bâtiment B, appartement 2",
      ownerName: "Ndèye Fall", ownerPhone: "+221779000001", ownerEmail: "ndeye.fall@smartone.pro",
    },
  });

  console.log("Utilisateurs…");
  const superadmin = await demoUser({
    phone: "+221770000000", name: "Super Admin SmartOne", email: "admin@smartone.pro",
    role: "SUPERADMIN", isVerified: true, password: "Admin2026!",
  });
  const manager1 = await demoUser({
    phone: "+221771234567", name: "Moussa Diagne", email: "syndic.almadies@smartone.pro",
    role: "MANAGER", residenceId: almadies.id, isVerified: true, password: "Syndic2026!",
  });
  const guard1 = await demoUser({
    phone: "+221775550000", name: "Cheikh Ndiaye", email: "gardien.almadies@smartone.pro",
    role: "GUARD", residenceId: almadies.id, isVerified: true, password: "Gardien2026!",
  });
  const guard2 = await demoUser({
    phone: "+221775550001", name: "Ibrahima Camara", email: "gardien2.almadies@smartone.pro",
    role: "GUARD", residenceId: almadies.id, isVerified: true, password: "Gardien2026!",
  });
  await demoUser({ phone: "+221771234568", name: "Aminata Seck", email: "syndic.ngor@smartone.pro", role: "MANAGER", residenceId: ngor.id, isVerified: true, password: "Syndic2026!" });
  await demoUser({ phone: "+221775550002", name: "Lamine Faye", email: "gardien.ngor@smartone.pro", role: "GUARD", residenceId: ngor.id, isVerified: true, password: "Gardien2026!" });

  // Villa 12 — famille Ndiaye
  const awa = await demoUser({
    phone: "+221776000000", name: "Awa Ndiaye", email: "resident@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  const omar = await demoUser({
    phone: "+221776000001", name: "Omar Ndiaye", email: "omar.ndiaye@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MR",
  });
  const fatou = await demoUser({
    phone: "+221776000002", name: "Fatou Ndiaye", email: "fatou.ndiaye@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  const mareme = await demoUser({
    phone: "+221776000003", name: "Marème Sow", email: "mareme.sow@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  await db.logementMember.createMany({
    data: [
      { userId: awa.id, logementId: villa12.id, type: "RESIDENT", isPrimary: true },
      { userId: omar.id, logementId: villa12.id, type: "CONJOINT" },
      { userId: fatou.id, logementId: villa12.id, type: "ENFANT" },
      { userId: mareme.id, logementId: villa12.id, type: "PERSONNEL" },
    ],
  });

  // Villa 7 — famille Diallo
  const karim = await demoUser({
    phone: "+221777000000", name: "Karim Diallo", email: "karim.diallo@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MR",
  });
  const aida = await demoUser({
    phone: "+221777000001", name: "Aïda Diallo", email: "aida.diallo@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  await db.logementMember.createMany({
    data: [
      { userId: karim.id, logementId: villa7.id, type: "RESIDENT", isPrimary: true },
      { userId: aida.id, logementId: villa7.id, type: "CONJOINT" },
    ],
  });

  // Villa 21 + Ngor
  const sophie = await demoUser({
    phone: "+221776500000", name: "Sophie Martin", email: "sophie.martin@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  await db.logementMember.create({ data: { userId: sophie.id, logementId: villa21.id, type: "RESIDENT", isPrimary: true } });
  const alioune = await demoUser({
    phone: "+221778000000", name: "Alioune Badara", email: "alioune.badara@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MR",
  });
  await db.logementMember.create({ data: { userId: alioune.id, logementId: villaAlba.id, type: "RESIDENT", isPrimary: true } });

  // Appartement A3 + Appartement B2 — propriétaires supplémentaires
  const moussa = await demoUser({
    phone: "+221779000000", name: "Moussa Sarr", email: "moussa.sarr@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MR",
  });
  await db.logementMember.create({ data: { userId: moussa.id, logementId: aptA3.id, type: "RESIDENT", isPrimary: true } });
  const ndeye = await demoUser({
    phone: "+221779000001", name: "Ndèye Fall", email: "ndeye.fall@smartone.pro",
    role: "RESIDENT", isVerified: true, password: "Resident2026!", civility: "MME",
  });
  const aptB2 = await db.logement.findFirst({ where: { residenceId: ngor.id, name: "Appartement B2" } });
  if (aptB2) {
    await db.logementMember.create({ data: { userId: ndeye.id, logementId: aptB2.id, type: "RESIDENT", isPrimary: true } });
  }

  console.log("Abonnements…");
  await db.subscription.createMany({
    data: [
      {
        residenceId: almadies.id,
        plan: "PREMIUM",
        status: "ACTIVE",
        startsAt: daysAgo(60),
        endsAt: daysAhead(30),
      },
      {
        residenceId: ngor.id,
        plan: "STANDARD",
        status: "ACTIVE",
        startsAt: daysAgo(15),
        endsAt: daysAhead(75),
      },
    ],
  });

  console.log("Historique de scans (7 jours)…");
  const scans: {
    logementId: string;
    userId?: string;
    invitationId?: string;
    personName: string;
    personType: string;
    direction: string;
    result: string;
    scannedById: string | null;
    scannedByName: string | null;
    createdAt: Date;
  }[] = [];
  const routine: { user: { id: string; name: string }; logementId: string; entries: number[][]; exits: number[][] }[] = [
    { user: awa, logementId: villa12.id, entries: [[7, 42]], exits: [[18, 55]] },
    { user: omar, logementId: villa12.id, entries: [[8, 12], [16, 4]], exits: [[9, 30]] },
    { user: fatou, logementId: villa12.id, entries: [[17, 32]], exits: [[8, 5]] },
    { user: mareme, logementId: villa12.id, entries: [[7, 30]], exits: [[15, 10]] },
    { user: karim, logementId: villa7.id, entries: [[6, 50]], exits: [[19, 20]] },
    { user: aida, logementId: villa7.id, entries: [[9, 15]], exits: [[12, 45]] },
  ];
  for (let day = 6; day >= 0; day--) {
    const base = daysAgo(day);
    for (const r of routine) {
      for (const [h, m] of r.entries) {
        scans.push({
          logementId: r.logementId,
          userId: r.user.id,
          personName: r.user.name,
          personType: "MEMBER",
          direction: "ENTRY",
          result: "AUTHORIZED",
          scannedById: guard1.id,
          scannedByName: guard1.name,
          createdAt: atTime(base, h, m),
        });
      }
      for (const [h, m] of r.exits) {
        scans.push({
          logementId: r.logementId,
          userId: r.user.id,
          personName: r.user.name,
          personType: "MEMBER",
          direction: "EXIT",
          result: "AUTHORIZED",
          scannedById: day % 2 === 0 ? guard1.id : guard2.id,
          scannedByName: day % 2 === 0 ? guard1.name : guard2.name,
          createdAt: atTime(base, h, m),
        });
      }
    }
    // Visiteurs quotidiens
    const guests = [
      { name: "Ndèye Fall (ménage)", day: 6 },
      { name: "Moussa (Livraison Eau)", day: 5 },
      { name: "Dr Fall (visite domicile)", day: 4 },
      { name: "Famille Sène (visite)", day: 3 },
      { name: "Glovo Aliou", day: 2 },
      { name: "Modou Fall (plombier)", day: 1 },
    ];
    for (const g of guests.filter((x) => x.day === day)) {
      scans.push({
        logementId: villa12.id,
        personName: g.name,
        personType: g.name.includes("Livraison") || g.name.includes("Glovo") ? "DELIVERY" : "GUEST",
        direction: "ENTRY",
        result: "AUTHORIZED",
        scannedById: guard1.id,
        scannedByName: guard1.name,
        createdAt: atTime(base, 11, 20),
      });
    }
  }
  // Aujourd'hui (présence courante)
  const today = new Date();
  scans.push(
    {
      logementId: villa12.id, userId: fatou.id, personName: fatou.name, personType: "MEMBER",
      direction: "ENTRY", result: "AUTHORIZED", scannedById: guard1.id, scannedByName: guard1.name,
      createdAt: atTime(today, 17, 32),
    },
    {
      logementId: villa12.id, userId: omar.id, personName: omar.name, personType: "MEMBER",
      direction: "ENTRY", result: "AUTHORIZED", scannedById: guard1.id, scannedByName: guard1.name,
      createdAt: atTime(today, 16, 4),
    },
    {
      logementId: villa12.id, userId: mareme.id, personName: mareme.name, personType: "MEMBER",
      direction: "ENTRY", result: "AUTHORIZED", scannedById: guard1.id, scannedByName: guard1.name,
      createdAt: atTime(today, 7, 30),
    },
    {
      logementId: villa12.id, userId: awa.id, personName: awa.name, personType: "MEMBER",
      direction: "EXIT", result: "AUTHORIZED", scannedById: guard1.id, scannedByName: guard1.name,
      createdAt: atTime(today, 7, 45),
    },
    {
      logementId: villa7.id, userId: karim.id, personName: karim.name, personType: "MEMBER",
      direction: "ENTRY", result: "AUTHORIZED", scannedById: guard2.id, scannedByName: guard2.name,
      createdAt: atTime(today, 6, 50),
    },
    {
      logementId: villa7.id, userId: aida.id, personName: aida.name, personType: "MEMBER",
      direction: "ENTRY", result: "AUTHORIZED", scannedById: guard2.id, scannedByName: guard2.name,
      createdAt: atTime(today, 9, 15),
    }
  );
  await db.scan.createMany({ data: scans });
  console.log(`${scans.length} scans créés`);

  console.log("Invitations…");
  const inv1 = await db.invitation.create({
    data: {
      logementId: villa12.id, guestName: "Aïssatou Ba", qrCode: invCode(), type: "GUEST",
      startAt: atTime(today, 18, 0), endAt: atTime(today, 22, 0), maxUses: 1,
      note: "Cousine d'Omar — dîner",
    },
  });
  const inv2 = await db.invitation.create({
    data: {
      logementId: villa12.id, guestName: "Yassine (Glovo)", qrCode: invCode(), type: "DELIVERY",
      startAt: new Date(today.getTime() - 5 * 60 * 1000),
      endAt: new Date(today.getTime() + 15 * 60 * 1000), maxUses: 1,
      note: "Commande #4457",
    },
  });
  const inv3 = await db.invitation.create({
    data: {
      logementId: villa7.id, guestName: "Modou Fall (plombier)", qrCode: invCode(), type: "ARTISAN",
      startAt: atTime(daysAhead(1), 9, 0), endAt: atTime(daysAhead(1), 12, 0), maxUses: 1,
      note: "Réparation fuite cuisine",
    },
  });
  await db.invitation.create({
    data: {
      logementId: villa12.id, guestName: "Ndèye Fall (ménage)", qrCode: invCode(), type: "GUEST",
      startAt: atTime(daysAgo(1), 8, 0), endAt: atTime(daysAgo(1), 18, 0), maxUses: 1, usedCount: 1, status: "USED",
    },
  });
  // Génération en masse — anniversaire à la Villa 21
  for (let i = 1; i <= 5; i++) {
    await db.invitation.create({
      data: {
        logementId: villa21.id, guestName: `Invité anniversaire ${i}`, qrCode: invCode(), type: "GUEST",
        startAt: atTime(daysAhead(1), 15, 0), endAt: atTime(daysAhead(1), 21, 0), maxUses: 1,
        note: "Anniversaire Emma — lot de 30",
      },
    });
  }

  console.log("Espaces communs…");
  await db.espace.createMany({
    data: [
      { residenceId: almadies.id, name: "Piscine centrale", icon: "Waves", capacity: 3, openHour: 7, closeHour: 21, slotMinutes: 120 },
      { residenceId: almadies.id, name: "Court de tennis", icon: "Volleyball", capacity: 1, openHour: 8, closeHour: 22, slotMinutes: 120 },
      { residenceId: almadies.id, name: "Salle de fitness", icon: "Dumbbell", capacity: 2, openHour: 6, closeHour: 22, slotMinutes: 120 },
      { residenceId: almadies.id, name: "Salle de fête", icon: "PartyPopper", capacity: 1, openHour: 10, closeHour: 23, slotMinutes: 240 },
      { residenceId: ngor.id, name: "Piscine Ngor", icon: "Waves", capacity: 2, openHour: 8, closeHour: 20, slotMinutes: 120 },
    ],
  });

  console.log("Maison intelligente — appareils par logement…");
  const deviceDefaults: { type: string; name: string; state: string }[] = [
    { type: "PORTE", name: "Porte principale", state: "VERROUILLEE" },
    { type: "PORTAIL", name: "Portail d'entrée", state: "FERME" },
    { type: "ALARME", name: "Alarme villa", state: "DESACTIVEE" },
    { type: "CAMERA", name: "Caméra d'entrée", state: "EN_LIGNE" },
    { type: "CLIM", name: "Climatisation salon", state: "ETEINTE" },
    { type: "EAU", name: "Vanne d'eau générale", state: "OUVERTE" },
  ];
  for (const logement of [villa12, villa7, villa21, aptA3, villaAlba]) {
    for (const d of deviceDefaults) {
      await db.maisonDevice.create({
        data: { logementId: logement.id, name: d.name, type: d.type, state: d.state },
      });
    }
  }
  await db.maisonEvenement.createMany({
    data: [
      { residenceId: almadies.id, logementId: villa12.id, deviceType: "PORTAIL", action: "PORTAIL_OUVERT", source: "QR", userName: "Yassine (Glovo)", detail: "Ouverture via QR livreur 15 min", createdAt: atTime(daysAgo(2), 12, 40) },
      { residenceId: almadies.id, logementId: villa12.id, deviceType: "ALARME", action: "ALARME_ACTIVEE", source: "MODE_ABSENT", userName: "Awa Ndiaye", detail: "Mode Absent activé avant le départ famille", createdAt: atTime(daysAgo(2), 7, 20) },
      { residenceId: almadies.id, logementId: villa12.id, deviceType: "ALARME", action: "ALARME_DESACTIVEE", source: "QR", userName: "Omar Ndiaye", detail: "Retour à la maison", createdAt: atTime(daysAgo(2), 16, 4) },
    ],
  });

  console.log("Marketplace — boutiques partenaires de la zone…");
  const superette = await db.boutique.create({
    data: {
      residenceId: almadies.id, name: "Supérette Almadies Center", category: "SUPERETTE",
      phone: "+221338203455", address: "Route de Ngor, face pharmacie", commissionRate: 0.07,
    },
  });
  const boulangerie = await db.boutique.create({
    data: {
      residenceId: almadies.id, name: "Boulangerie Le Fournil", category: "BOULANGERIE",
      phone: "+221338204410", address: "Route des Almadies, corniche", commissionRate: 0.06,
    },
  });
  const boucherie = await db.boutique.create({
    data: {
      residenceId: almadies.id, name: "Boucherie Ba", category: "BOUCHERIE",
      phone: "+221775520118", address: "Marché des Almadies, allée 2", commissionRate: 0.08,
    },
  });
  const poissonnerie = await db.boutique.create({
    data: {
      residenceId: almadies.id, name: "Poissonnerie Soumbédioune Frais", category: "POISSONNERIE",
      phone: "+221774330920", address: "Route de Ngor, après rond-point", commissionRate: 0.08,
    },
  });
  const pharmacieShop = await db.boutique.create({
    data: {
      residenceId: almadies.id, name: "Pharmacie du Littoral", category: "PHARMACIE",
      phone: "+221338203322", address: "Route de la Corniche, Almadies", commissionRate: 0.05,
    },
  });
  await db.produit.createMany({
    data: [
      // Supérette
      { boutiqueId: superette.id, name: "Riz brisé 25 kg", price: 12500, unit: "sac", stock: 20 },
      { boutiqueId: superette.id, name: "Lait frais 1 L", price: 1200, unit: "brique", stock: 40 },
      { boutiqueId: superette.id, name: "Huile végétale 5 L", price: 6500, unit: "bidon", stock: 15 },
      { boutiqueId: superette.id, name: "Eau Cristine 1,5 L (pack 6)", price: 2100, unit: "pack", stock: 30 },
      { boutiqueId: superette.id, name: "Œufs frais (plateau 30)", price: 3000, unit: "plateau", stock: 12 },
      { boutiqueId: superette.id, name: "Café Nescafé 100 g", price: 3500, unit: "pot", stock: 10 },
      // Boulangerie
      { boutiqueId: boulangerie.id, name: "Baguette tradition", price: 250, unit: "pièce", stock: 60 },
      { boutiqueId: boulangerie.id, name: "Pain complet", price: 400, unit: "pièce", stock: 25 },
      { boutiqueId: boulangerie.id, name: "Croissant", price: 600, unit: "pièce", stock: 30 },
      { boutiqueId: boulangerie.id, name: "Pain de mie", price: 1500, unit: "paquet", stock: 14 },
      // Boucherie
      { boutiqueId: boucherie.id, name: "Bœuf de brousse", price: 5500, unit: "kg", stock: 18 },
      { boutiqueId: boucherie.id, name: "Poulet fermier", price: 4500, unit: "pièce", stock: 10 },
      { boutiqueId: boucherie.id, name: "Mouton", price: 6500, unit: "kg", stock: 12 },
      // Poissonnerie
      { boutiqueId: poissonnerie.id, name: "Thiof", price: 8000, unit: "kg", stock: 8 },
      { boutiqueId: poissonnerie.id, name: "Capitaine", price: 6000, unit: "kg", stock: 10 },
      { boutiqueId: poissonnerie.id, name: "Sardines", price: 2500, unit: "kg", stock: 20 },
      { boutiqueId: poissonnerie.id, name: "Crevettes roses", price: 12000, unit: "kg", stock: 6 },
      // Pharmacie
      { boutiqueId: pharmacieShop.id, name: "Paracétamol 500 mg (16 cp)", price: 1500, unit: "boîte", stock: 40 },
      { boutiqueId: pharmacieShop.id, name: "Sirop vitamines enfant", price: 3500, unit: "flacon", stock: 20 },
      { boutiqueId: pharmacieShop.id, name: "Gel hydroalcoolique 250 ml", price: 2000, unit: "flacon", stock: 25 },
    ],
  });
  // Commande récurrente démo : "Pain + lait tous les matins à 7h" — Villa 12
  const baguette = await db.produit.findFirst({ where: { boutiqueId: boulangerie.id, name: "Baguette tradition" } });
  const lait = await db.produit.findFirst({ where: { boutiqueId: superette.id, name: "Lait frais 1 L" } });
  const nextRun = new Date();
  nextRun.setDate(nextRun.getDate() + 1);
  nextRun.setHours(7, 0, 0, 0);
  await db.commandeRecurrente.create({
    data: {
      logementId: villa12.id, boutiqueId: boulangerie.id, userId: awa.id,
      items: JSON.stringify([
        { produitId: baguette?.id, name: "Baguette tradition", price: 250, qty: 2 },
        { produitId: lait?.id, name: "Lait frais 1 L", price: 1200, qty: 1 },
      ]),
      heure: 7, jours: "1,2,3,4,5,6,7", nextRunAt: nextRun,
    },
  });

  console.log("Communauté — événements, groupes, sondage…");
  const evtFmt = (d: Date) => d.toISOString().slice(0, 10);
  const evtCode = () => `EVT-${randomBytes(3).toString("hex").toUpperCase()}`;
  const evtFete = await db.evenement.create({
    data: {
      residenceId: almadies.id, createdBy: manager1.id, title: "Fête des voisins",
      description: "Grillades et jus offerts par le syndic. Apportez une spécialité à partager ! Musique live à partir de 19h.",
      category: "FETE", location: "Espace vert central", date: evtFmt(daysAhead(3)),
      startMin: 17 * 60, endMin: 22 * 60, qrToken: evtCode(),
    },
  });
  const evtTennis = await db.evenement.create({
    data: {
      residenceId: almadies.id, createdBy: manager1.id, title: "Tournoi de tennis de la résidence",
      description: "Tournoi en double, niveau libre. Raquettes fournies. Inscription par logement, 16 places.",
      category: "SPORT", location: "Cour de tennis", date: evtFmt(daysAhead(6)),
      startMin: 16 * 60, endMin: 19 * 60, capacity: 16, qrToken: evtCode(),
    },
  });
  const evtYoga = await db.evenement.create({
    data: {
      residenceId: almadies.id, createdBy: manager1.id, title: "Yoga piscine",
      description: "Séance de yoga au bord de la piscine avec coach diplômée. Tapis fournis, apportez de l'eau.",
      category: "YOGA", location: "Piscine centrale", date: evtFmt(daysAhead(2)),
      startMin: 7 * 60, endMin: 8 * 60, capacity: 15, qrToken: evtCode(),
    },
  });
  await db.evenement.create({
    data: {
      residenceId: almadies.id, createdBy: manager1.id, title: "Vide-grenier des résidents",
      description: "Vendez ce qui dort dans votre garage. Emplacement 2x2 m offert, inscrivez-vous à la guérite.",
      category: "VIDE_GRENIER", location: "Parking visiteurs", date: evtFmt(daysAhead(12)),
      startMin: 9 * 60, endMin: 14 * 60, qrToken: evtCode(),
    },
  });
  const evtCode2 = () => `EVR-${randomBytes(3).toString("hex").toUpperCase()}`;
  await db.evenementInscription.createMany({
    data: [
      { evenementId: evtFete.id, userId: awa.id, logementId: villa12.id, qrCode: evtCode2() },
      { evenementId: evtFete.id, userId: omar.id, logementId: villa12.id, qrCode: evtCode2() },
      { evenementId: evtFete.id, userId: karim.id, logementId: villa7.id, qrCode: evtCode2() },
      { evenementId: evtTennis.id, userId: karim.id, logementId: villa7.id, qrCode: evtCode2() },
      { evenementId: evtYoga.id, userId: sophie.id, logementId: villa21.id, qrCode: evtCode2() },
    ],
  });
  const grpFoot = await db.groupe.create({
    data: {
      residenceId: almadies.id, name: "Foot du dimanche", theme: "SPORT",
      description: "Match amical chaque dimanche 10h au stade Lat Dior. Tous niveaux, après le match : jus de gingembre.",
      createdBy: karim.id,
    },
  });
  const grpMamans = await db.groupe.create({
    data: {
      residenceId: almadies.id, name: "Mamans de la résidence", theme: "MAMANS",
      description: "Entraide entre mamans : nounous recommandées, covoiturage école, échange de vêtements enfants.",
      createdBy: awa.id,
    },
  });
  const grpRunning = await db.groupe.create({
    data: {
      residenceId: almadies.id, name: "Running Almadies", theme: "RUNNING",
      description: "Sortie running mardi et jeudi 6h, corniche des Almadies. Départ portail principal, tous niveaux.",
      createdBy: sophie.id,
    },
  });
  await db.groupeMembre.createMany({
    data: [
      { groupId: grpFoot.id, userId: karim.id, role: "ADMIN" },
      { groupId: grpFoot.id, userId: omar.id },
      { groupId: grpFoot.id, userId: guard1.id },
      { groupId: grpMamans.id, userId: awa.id, role: "ADMIN" },
      { groupId: grpMamans.id, userId: aida.id },
      { groupId: grpMamans.id, userId: sophie.id },
      { groupId: grpRunning.id, userId: sophie.id, role: "ADMIN" },
      { groupId: grpRunning.id, userId: omar.id },
    ],
  });
  const sondage1 = await db.sondage.create({
    data: {
      residenceId: almadies.id, createdBy: manager1.id,
      question: "On repeint le hall en blanc ou beige ?",
      options: JSON.stringify(["Blanc", "Beige", "Terracotta"]),
      closesAt: daysAhead(5),
    },
  });
  await db.sondageVote.createMany({
    data: [
      { sondageId: sondage1.id, optionIndex: 1, userId: awa.id, logementId: villa12.id },
      { sondageId: sondage1.id, optionIndex: 0, userId: karim.id, logementId: villa7.id },
      { sondageId: sondage1.id, optionIndex: 1, userId: sophie.id, logementId: villa21.id },
    ],
  });

  console.log("Sécurité — véhicules enregistrés…");
  await db.vehicule.createMany({
    data: [
      { residenceId: almadies.id, logementId: villa12.id, userId: awa.id, plate: "DK-4412-AB", model: "Toyota Land Cruiser", color: "Blanc" },
      { residenceId: almadies.id, logementId: villa12.id, userId: omar.id, plate: "DK-8177-CD", model: "Hyundai Tucson", color: "Noir" },
      { residenceId: almadies.id, logementId: villa7.id, userId: karim.id, plate: "DK-2390-CD", model: "Peugeot 3008", color: "Gris" },
      { residenceId: almadies.id, logementId: villa21.id, userId: sophie.id, plate: "DK-5634-EF", model: "Mercedes Classe A", color: "Argent" },
    ],
  });

  console.log("Gestion locative — séjours…");
  const sejourInv = await db.invitation.create({
    data: {
      logementId: villa21.id, guestName: "Claire Dubois (locataire)", qrCode: invCode(), type: "GUEST",
      startAt: atTime(daysAgo(1), 12, 0), endAt: atTime(daysAhead(4), 12, 0), maxUses: 9999,
      note: "Séjour Airbnb — accès temporaire villa + piscine",
    },
  });
  await db.sejour.create({
    data: {
      residenceId: almadies.id, logementId: villa21.id, ownerUserId: sophie.id,
      locataireName: "Claire Dubois", locatairePhone: "+33780123456",
      startDate: evtFmt(daysAgo(1)), endDate: evtFmt(daysAhead(4)), persons: 3,
      wifiCode: "Almadies-Guest-2026", caution: 100000, statut: "EN_COURS", invitationId: sejourInv.id,
    },
  });
  const sejourInv2 = await db.invitation.create({
    data: {
      logementId: villa7.id, guestName: "M. Thierno Diaw (locataire)", qrCode: invCode(), type: "GUEST",
      startAt: atTime(daysAhead(7), 14, 0), endAt: atTime(daysAhead(12), 10, 0), maxUses: 9999,
      note: "Séjour meublé — accès temporaire",
    },
  });
  await db.sejour.create({
    data: {
      residenceId: almadies.id, logementId: villa7.id, ownerUserId: karim.id,
      locataireName: "Thierno Diaw", locatairePhone: "+221779990011",
      startDate: evtFmt(daysAhead(7)), endDate: evtFmt(daysAhead(12)), persons: 2,
      wifiCode: "Villa7-Wifi", caution: 50000, statut: "A_VENIR", invitationId: sejourInv2.id,
    },
  });

  console.log("Services…");
  await db.service.createMany({
    data: [
      // Pharmacies (garde jour / nuit)
      { category: "PHARMACY", name: "Pharmacie Mermoz", phone: "+221338590000", zone: "Mermoz", distanceKm: 1.4, dutyPeriod: "DAY", isOnDuty: true, verified: true, address: "Route Cheikh Anta Diop, Mermoz" },
      { category: "PHARMACY", name: "Pharmacie Ngor Almadies", phone: "+221338202001", zone: "Ngor", distanceKm: 2.3, dutyPeriod: "NIGHT", isOnDuty: false, verified: true, address: "Route de Ngor, Ngor Almadies" },
      { category: "PHARMACY", name: "Pharmacie Fann", phone: "+221338250033", zone: "Fann", distanceKm: 3.1, dutyPeriod: "DAY", isOnDuty: false, verified: true, address: "Avenue Cheikh Anta Diop, Fann" },
      { category: "PHARMACY", name: "Pharmacie Almadies Marine", phone: "+221338203322", zone: "Almadies", distanceKm: 0.9, dutyPeriod: "NIGHT", isOnDuty: false, verified: true, address: "Route de la Corniche, Almadies" },
      // Médecins
      { category: "DOCTOR", name: "Dr Adama Fall", phone: "+221771110022", zone: "Almadies", specialty: "Généraliste", houseCall: true, rating: 4.8, ratingCount: 34, distanceKm: 1.2, verified: true, available: true },
      { category: "DOCTOR", name: "Dr Ndèye Coumba Sow", phone: "+221776550334", zone: "Mermoz", specialty: "Pédiatre", houseCall: true, rating: 4.9, ratingCount: 51, distanceKm: 2.0, verified: true, available: true },
      { category: "DOCTOR", name: "Dr Cheikh Tidiane Ba", phone: "+221774421590", zone: "Fann", specialty: "Dentiste", houseCall: false, rating: 4.5, ratingCount: 27, distanceKm: 3.4, verified: true, available: true },
      // Artisans vérifiés
      { category: "ARTISAN", name: "Ibrahima Gueye", phone: "+221773201145", zone: "Almadies", specialty: "Électricien", rating: 4.7, ratingCount: 41, priceRange: "5 000 – 15 000 FCFA", distanceKm: 1.0, verified: true, available: true },
      { category: "ARTISAN", name: "Modou Fall", phone: "+221776339900", zone: "Mermoz", specialty: "Plombier", rating: 4.6, ratingCount: 38, priceRange: "5 000 – 20 000 FCFA", distanceKm: 2.4, verified: true, available: true },
      { category: "ARTISAN", name: "Clim Tech Dakar", phone: "+221775510708", zone: "Almadies", specialty: "Climatisation", rating: 4.4, ratingCount: 22, priceRange: "8 000 – 25 000 FCFA", distanceKm: 1.8, verified: true, available: false },
      { category: "ARTISAN", name: "SeneX Serrurerie", phone: "+221770901455", zone: "Ngor", specialty: "Serrurier", rating: 4.8, ratingCount: 30, priceRange: "10 000 – 30 000 FCFA", distanceKm: 2.9, verified: true, available: true },
      // Bonnes adresses
      { category: "ADDRESS", name: "Le Ndouq", phone: "+221338209101", zone: "Almadies", specialty: "Restaurant", rating: 4.7, ratingCount: 120, distanceKm: 1.5, verified: true, address: "Route des Almadies" },
      { category: "ADDRESS", name: "Almadies Market", phone: "+221338203455", zone: "Almadies", specialty: "Supérette", rating: 4.3, ratingCount: 89, distanceKm: 0.7, verified: true, address: "Route de Ngor" },
      { category: "ADDRESS", name: "Pressing Express Dakar", phone: "+221774220118", zone: "Mermoz", specialty: "Pressing", rating: 4.2, ratingCount: 45, distanceKm: 2.2, verified: true, address: "Cité Keur Gorgui" },
      { category: "ADDRESS", name: "Ngor Style Coiffure", phone: "+221771650337", zone: "Ngor", specialty: "Coiffeur", rating: 4.6, ratingCount: 67, distanceKm: 2.6, verified: true, address: "Village de Ngor" },
    ],
  });

  console.log("Annonces & signalements…");
  await db.announcement.createMany({
    data: [
      { residenceId: almadies.id, title: "Coupure d'eau programmée", content: "Chers résidents, une coupure d'eau est prévue jeudi de 9h à 15h pour travaux de la SONES sur la conduite principale. Merci de constituer des réserves. Le Syndic.", pinned: true },
      { residenceId: almadies.id, title: "Fête des voisins samedi", content: "La fête des voisins se tiendra samedi à partir de 17h à l'espace vert central. Grillades et jus offerts par le syndic, apportez une spécialité à partager !", pinned: false },
      { residenceId: almadies.id, title: "Travaux portail nord", content: "Le portail nord sera en maintenance lundi entre 8h et 12h. Utilisez le portail principal.", pinned: false },
    ],
  });
  await db.report.createMany({
    data: [
      { residenceId: almadies.id, logementId: villa12.id, authorId: awa.id, description: "Fuite d'eau au niveau du compteur de la villa, l'eau s'écoule en continu depuis ce matin.", location: "Villa 12 — devant le garage", status: "RECEIVED" },
      { residenceId: almadies.id, authorId: karim.id, description: "Lampadaire du pâté Villa 9 à 15 éteint depuis 3 jours, allée très sombre la nuit.", location: "Allée centrale, entre Villa 9 et 15", status: "IN_PROGRESS" },
      { residenceId: almadies.id, authorId: sophie.id, description: "Poubelle débordante près de l'espace vert.", location: "Espace vert central", status: "RESOLVED" },
    ],
  });

  console.log("Liste de courses Villa 12…");
  await db.shoppingItem.createMany({
    data: [
      { logementId: villa12.id, name: "Riz brisé 25 kg", quantity: 1 },
      { logementId: villa12.id, name: "Huile végétale 5 L", quantity: 2 },
      { logementId: villa12.id, name: "Café Nescafé", quantity: 1, done: true },
      { logementId: villa12.id, name: "Pain", quantity: 4 },
      { logementId: villa12.id, name: "Lait frais", quantity: 3 },
    ],
  });

  console.log("Notifications de démonstration…");
  await db.notification.createMany({
    data: [
      { userId: awa.id, title: "Enfant rentré", body: "Fatou Ndiaye vient de rentrer à la maison (Villa 12). Scan à 17:32 par la guérite.", type: "CHILD_HOME" },
      { userId: awa.id, title: "Coupure d'eau programmée", body: "Jeudi de 9h à 15h — pensez à constituer des réserves.", type: "ANNOUNCEMENT" },
      { userId: karim.id, title: "Signalement mis à jour", body: "Votre signalement « Lampadaire éteint » est passé en cours de traitement.", type: "REPORT" },
    ],
  });

  console.log("Comptes de démonstration :");
  console.log(`  Superadmin : +221770000000 (${superadmin.name})`);
  console.log(`  Syndic Almadies : +221771234567 (${manager1.name})`);
  console.log(`  Gardien : +221775550000 (${guard1.name})`);
  console.log(`  Résidente Villa 12 : +221776000000 (${awa.name})`);
  console.log(`  Codes résidence : ALMADIES01 / NGOR02`);
  console.log(`  QR invitations du jour : ${inv1.qrCode} (Aïssatou Ba), ${inv2.qrCode} (Glovo — 15 min)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
