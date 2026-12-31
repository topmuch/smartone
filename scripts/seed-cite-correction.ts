/**
 * Seed démo — CORRECTION COMPLÈTE SMART CITÉ (bloc 21 points).
 * Noms exigés par le résident : Marème Sow (Ma maison + Mon personnel, sync),
 * Marie Sène (cuisinière), Ndèye Fall (femme de ménage — jamais dans les invitations).
 * Invitation UTILISÉE avec heures réelles, invitation ACTIVE avec plaque/véhicule,
 * QR RÉVOQUÉ (pour la capture du refus à la guérite), expirée jamais venu,
 * lot nominatif avec 2 arrivés, scans du matin réalistes, alerte sécurité + message ordinaire.
 * Idempotent : purge et recrée la résidence démo.
 * Usage : bun scripts/seed-cite-correction.ts
 */
import { PrismaClient } from "@prisma/client";
import { hashSync } from "bcryptjs";

const db = new PrismaClient();
const MDP = "Resident2026!";
const EMAIL_RESIDENT = "resident-cite@smartone.pro";
const EMAIL_GUARD = "vigile-cite@smartone.pro";
const EMAIL_SYNDIC = "syndic-cite@smartone.pro";
const RESIDENCE_NAME = "Résidence Almadies Palm";
const RUN = Date.now();

function at(hour: number, minute: number, dayOffset = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function secours(): string {
  return String(100_000 + Math.floor(Math.random() * 900_000));
}

function codeQr(): string {
  const b = Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, "X");
  return `INV-${b}${Math.floor(Math.random() * 90 + 10)}`;
}

async function main() {
  // Idempotence : purge de la résidence démo précédente
  const old = await db.residence.findFirst({ where: { name: RESIDENCE_NAME } });
  if (old) {
    // Ombre organisation CITE (journal infalsifiable) : ses scans d'abord, puis elle-même.
    const oldOrg = await db.organisation.findFirst({
      where: { type: "CITE", config: { contains: `"residenceId":"${old.id}"` } },
      select: { id: true },
    });
    if (oldOrg) {
      await db.scans.deleteMany({ where: { organisationId: oldOrg.id } });
      await db.organisation.delete({ where: { id: oldOrg.id } });
    }
    const logements = await db.logement.findMany({ where: { residenceId: old.id }, select: { id: true } });
    const ids = logements.map((l) => l.id);
    const members = await db.logementMember.findMany({ where: { logementId: { in: ids } }, select: { userId: true } });
    const users = await db.user.findMany({ where: { residenceId: old.id }, select: { id: true } });
    const userIds = [...new Set([...members.map((m) => m.userId), ...users.map((u) => u.id)])];
    await db.scan.deleteMany({ where: { logementId: { in: ids } } });
    await db.staffHoraire.deleteMany({ where: { logementId: { in: ids } } });
    await db.staffException.deleteMany({ where: { staff: { residenceId: old.id } } });
    await db.staffAssignment.deleteMany({ where: { staff: { residenceId: old.id } } });
    await db.staffMember.deleteMany({ where: { residenceId: old.id } });
    await db.invitation.deleteMany({ where: { logementId: { in: ids } } });
    await db.notification.deleteMany({ where: { userId: { in: userIds } } });
    await db.session.deleteMany({ where: { userId: { in: userIds } } });
    await db.logementMember.deleteMany({ where: { logementId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: userIds } } });
    await db.logement.deleteMany({ where: { residenceId: old.id } });
    await db.residence.delete({ where: { id: old.id } });
  }

  const passwordHash = hashSync(MDP, 10);

  const residence = await db.residence.create({
    data: { name: RESIDENCE_NAME, neighborhood: "Almadies", address: "Route des Almadies, Dakar", joinCode: `PALM${RUN % 100000}`, seuilInvites: 20 },
  });
  const logement = await db.logement.create({
    data: { residenceId: residence.id, name: "Villa 12", type: "VILLA", qrHouseCode: `MAISON-P${RUN % 100000}`, ownerName: "Moussa Diallo" },
  });

  // ── Comptes ──
  const resident = await db.user.create({
    data: { phone: "+221776000101", name: "Moussa Diallo", email: EMAIL_RESIDENT, passwordHash, role: "RESIDENT", civility: "MR", isVerified: true, photo: "/uploads/demo-moussa-diallo.png" },
  });
  const guard = await db.user.create({
    data: { phone: "+221776000102", name: "Ibra Guérite", email: EMAIL_GUARD, passwordHash, role: "GUARD", residenceId: residence.id },
  });
  const syndic = await db.user.create({
    data: { phone: "+221776000103", name: "Syndic Almadies", email: EMAIL_SYNDIC, passwordHash, role: "MANAGER", residenceId: residence.id },
  });
  await db.logementMember.create({ data: { logementId: logement.id, userId: resident.id, type: "RESIDENT", isPrimary: true } });

  // Membres de la maison (Ma maison en direct)
  const awa = await db.user.create({ data: { phone: "+221776000104", name: "Awa Diallo", role: "RESIDENT", civility: "MME", isVerified: true, photo: "/uploads/demo-awa-diallo.png" } });
  await db.logementMember.create({ data: { logementId: logement.id, userId: awa.id, type: "CONJOINT" } });
  const enfant = await db.user.create({ data: { phone: "+221776000105", name: "Serigne Diallo", role: "RESIDENT", isVerified: true, photo: "/uploads/demo-serigne-diallo.png" } });
  await db.logementMember.create({ data: { logementId: logement.id, userId: enfant.id, type: "ENFANT", dateNaissance: new Date(2017, 3, 12) } });

  // ── Scans du matin réalistes (Ma maison en direct remplie) ──
  // Moussa entré 7h12 (toujours là) · Awa entrée 7h40 sortie 8h05 (travail)
  // · Serigne PAS ENCORE RENTRÉ de l'école (aucun scan — voulu)
  const scanBase = { logementId: logement.id, result: "AUTHORIZED" as const, scannedById: guard.id, scannedByName: guard.name };
  await db.scan.create({ data: { ...scanBase, userId: resident.id, personName: resident.name, personType: "MEMBER", direction: "ENTRY", createdAt: at(7, 12) } });
  await db.scan.create({ data: { ...scanBase, userId: awa.id, personName: awa.name, personType: "MEMBER", direction: "ENTRY", createdAt: at(7, 40) } });
  await db.scan.create({ data: { ...scanBase, userId: awa.id, personName: awa.name, personType: "MEMBER", direction: "EXIT", createdAt: at(8, 5) } });

  // ── Personnel de maison (points 17-21) ──
  // Marème Sow — nounou, dans Ma maison ET Mon personnel (une seule carte).
  const mareme = await db.staffMember.create({
    data: {
      residenceId: residence.id, ownerLogementId: logement.id,
      name: "Marème Sow", phone: "+221776000106", type: "NOUNOU",
      qrCode: `STAFF-P${RUN % 100000}A`,
      photo: "/uploads/demo-mareme-sow.png",
      idNumber: "1990123482182",
      startDate: at(0, 0, -120),
      monthlySalary: 75000,
      advancesPaid: 15000,
      recupereEnfant: true,
      whatsappCardStatus: "SKIPPED",
      whatsappCardSentAt: at(7, 30),
      assignments: { create: { logementId: logement.id, days: "1,2,3,4,5,6", startHour: 7, startMinute: 30, endHour: 18, endMinute: 30, toleranceBefore: 30, toleranceAfter: 30 } },
    },
  });
  // Marie Sène — cuisinière, en service 8h10 → 11h30 (sortie déjà enregistrée).
  const marie = await db.staffMember.create({
    data: {
      residenceId: residence.id, ownerLogementId: logement.id,
      name: "Marie Sène", phone: "+221776000107", type: "CUISINIER",
      qrCode: `STAFF-P${RUN % 100000}B`,
      photo: "/uploads/demo-marie-sene.png",
      idNumber: "1988110244971",
      startDate: at(0, 0, -365),
      monthlySalary: 55000,
      whatsappCardStatus: "SKIPPED",
      assignments: { create: { logementId: logement.id, days: "1,2,3,4,5", startHour: 8, startMinute: 0, endHour: 16, endMinute: 0, toleranceBefore: 30, toleranceAfter: 30 } },
    },
  });
  // Ndèye Fall — femme de ménage, carte permanente (JAMAIS dans les invitations).
  const ndeye = await db.staffMember.create({
    data: {
      residenceId: residence.id, ownerLogementId: logement.id,
      name: "Ndèye Fall", phone: "+221776000108", type: "FEMME_DE_MENAGE",
      qrCode: `STAFF-P${RUN % 100000}C`,
      photo: "/uploads/demo-ndeye-fall.png",
      idNumber: "1995050966310",
      startDate: at(0, 0, -60),
      monthlySalary: 45000,
      whatsappCardStatus: "SKIPPED",
      assignments: { create: { logementId: logement.id, days: "1,2,3,4,5,6", startHour: 7, startMinute: 30, endHour: 12, endMinute: 30, toleranceBefore: 30, toleranceAfter: 30 } },
    },
  });
  // Horaires du jour depuis les scans réels :
  await db.staffHoraire.create({ data: { staffId: mareme.id, logementId: logement.id, entree: at(7, 42), alerte: "[]" } });
  const marieH = await db.staffHoraire.create({ data: { staffId: marie.id, logementId: logement.id, entree: at(8, 10), alerte: "[]" } });
  await db.staffHoraire.update({ where: { id: marieH.id }, data: { sortie: at(11, 30) } });
  await db.scan.create({ data: { ...scanBase, personName: mareme.name, personType: "STAFF", direction: "ENTRY", createdAt: at(7, 42) } });
  await db.scan.create({ data: { ...scanBase, personName: marie.name, personType: "STAFF", direction: "ENTRY", createdAt: at(8, 10) } });
  await db.scan.create({ data: { ...scanBase, personName: marie.name, personType: "STAFF", direction: "EXIT", createdAt: at(11, 30) } });

  // ── Invitations dans tous les états ──
  const jourDebut = at(0, 0);
  const jourFin = at(23, 59);
  // ACTIVE (avec plaque + véhicule + WhatsApp préparé) — capture « Révoquer / Prolonger »
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Aïssatou Ba", phone: "+221771234567",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, status: "ACTIVE",
      plate: "DK-1234-AB", persons: 3, vehicleAccess: true,
      note: "Apporte le gâteau d'anniversaire", whatsappStatus: "SKIPPED",
    },
  });
  // UTILISÉE avec heures réelles d'entrée et de sortie — capture point 12
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Fatou Ndiaye", phone: "+221765552211",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, usedCount: 1, status: "USED",
      entryAt: at(9, 12), exitAt: at(10, 47),
      plate: "DK-7788-CD", persons: 1, vehicleAccess: false,
      whatsappStatus: "SENT", whatsappSentAt: at(8, 40),
    },
  });
  // RÉVOQUÉE — capture du refus à la guérite (le test E2E scanne ce QR)
  const revoked = await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Omar Sy", phone: "+221780000000",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, status: "REVOKED",
      revokedAt: at(10, 0), note: "Finalement annulé", whatsappStatus: "NONE",
    },
  });
  // EXPIRÉE jamais venue (mention unique) — usage 0/1
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Cheikh Ndiaye", qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: at(18, 0, -1), endAt: at(22, 0, -1), maxUses: 1, status: "ACTIVE",
    },
  });

  // ── Lot nominatif d'événement : 5 invités, 2 arrivés ──
  const batchId = `LOT-CAPTURE${RUN % 100000}`;
  const invitesLot = [
    { name: "Awa Ba", entry: 9, minuteEntry: 5 },
    { name: "Cheikh Sarr", entry: 9, minuteEntry: 21 },
    { name: "Mariama Kane", entry: null, minuteEntry: 0 },
    { name: "Ibra Touré", entry: null, minuteEntry: 0 },
    { name: "Sokhna Mbaye", entry: null, minuteEntry: 0 },
  ];
  for (const g of invitesLot) {
    await db.invitation.create({
      data: {
        logementId: logement.id, guestName: g.name, qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
        startAt: jourDebut, endAt: jourFin, maxUses: 1, status: "ACTIVE",
        entryAt: g.entry != null ? at(g.entry, g.minuteEntry) : null,
        batchId, batchLabel: "Événement du jour",
        note: "Lot nominatif d'événement",
      },
    });
  }
  for (const g of invitesLot.filter((x) => x.entry != null)) {
    await db.scan.create({
      data: { ...scanBase, personName: g.name, personType: "GUEST", direction: "ENTRY", createdAt: at(g.entry!, g.minuteEntry) },
    });
  }

  // ── Notifications : 1 alerte sécurité critique (rare) + 1 message ordinaire ──
  await db.notification.create({
    data: { userId: resident.id, title: "Personne refusée à la guérite", body: "Un visiteur non attendu a été refusé à l'entrée de la Villa 12 (scan à 9h41).", type: "SECURITY", read: false },
  });
  await db.notification.create({
    data: { userId: resident.id, title: "Annonce du syndic", body: "Nettoyage des parties communes samedi matin.", type: "ANNOUNCEMENT", read: false },
  });

  console.log("Seed correction Smart Cité terminée :");
  console.log(`  Résident : ${EMAIL_RESIDENT} / ${MDP}`);
  console.log(`  Vigile   : ${EMAIL_GUARD} / ${MDP}`);
  console.log(`  Syndic   : ${EMAIL_SYNDIC} / ${MDP}`);
  console.log(`  QR révoqué (pour test refus guérite) : ${revoked.qrCode}`);
  console.log(`  Personnel : Marème Sow (${mareme.qrCode}) · Marie Sène (${marie.qrCode}) · Ndèye Fall (${ndeye.qrCode})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
