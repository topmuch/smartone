/**
 * Seed démo — module Invitations Smart Cité (captures du bloc invitations).
 * Crée : résidence + villa + résident/vigile/syndic démo, membres avec scans
 * (présences réelles), personnel de maison en service, invitations dans les
 * 4 états (active / utilisée / révoquée / jamais venu) + lot nominatif d'événement
 * avec 2 arrivés + notifications (sécurité non lue + message ordinaire).
 * Idempotent : supprime et recrée la résidence démo.
 * Usage : bun scripts/seed-invitations-demo.ts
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
    const logements = await db.logement.findMany({ where: { residenceId: old.id }, select: { id: true } });
    const ids = logements.map((l) => l.id);
    const members = await db.logementMember.findMany({ where: { logementId: { in: ids } }, select: { userId: true } });
    const users = await db.user.findMany({ where: { residenceId: old.id }, select: { id: true } });
    const userIds = [...new Set([...members.map((m) => m.userId), ...users.map((u) => u.id)])];
    await db.scan.deleteMany({ where: { logementId: { in: ids } } });
    await db.staffHoraire.deleteMany({ where: { logementId: { in: ids } } });
    await db.staffAssignment.deleteMany({ where: { logementId: { in: ids } } });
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
    data: { residenceId: residence.id, name: "Villa 12", type: "VILLA", qrHouseCode: `MAISON-P${RUN % 100000}`, ownerName: "Moussa Diop" },
  });

  // ── Comptes ──
  const resident = await db.user.create({
    data: { phone: "+221776000101", name: "Moussa Diop", email: EMAIL_RESIDENT, passwordHash: passwordHash, role: "RESIDENT", civility: "MR", isVerified: true },
  });
  const guard = await db.user.create({
    data: { phone: "+221776000102", name: "Vigile Almadies", email: EMAIL_GUARD, passwordHash: passwordHash, role: "GUARD", residenceId: residence.id },
  });
  const syndic = await db.user.create({
    data: { phone: "+221776000103", name: "Syndic Almadies", email: EMAIL_SYNDIC, passwordHash: passwordHash, role: "MANAGER", residenceId: residence.id },
  });
  await db.logementMember.create({ data: { logementId: logement.id, userId: resident.id, type: "RESIDENT", isPrimary: true } });

  // Membres de la maison (pour « Ma maison en direct »)
  const awa = await db.user.create({ data: { phone: "+221776000104", name: "Awa Fall", role: "RESIDENT", isVerified: true } });
  await db.logementMember.create({ data: { logementId: logement.id, userId: awa.id, type: "CONJOINT" } });
  const enfant = await db.user.create({ data: { phone: "+221776000105", name: "Serigne Diop", role: "RESIDENT", isVerified: true } });
  await db.logementMember.create({ data: { logementId: logement.id, userId: enfant.id, type: "ENFANT", dateNaissance: new Date(2012, 3, 12) } });

  // Présences réelles (scans de guérite) : Moussa rentré 8h03 · Awa sortie 17h12 · Serigne pas encore rentré
  await db.scan.create({ data: { logementId: logement.id, userId: resident.id, personName: resident.name, personType: "MEMBER", direction: "ENTRY", result: "AUTHORIZED", scannedById: guard.id, scannedByName: guard.name, createdAt: at(8, 3) } });
  await db.scan.create({ data: { logementId: logement.id, userId: awa.id, personName: awa.name, personType: "MEMBER", direction: "ENTRY", result: "AUTHORIZED", scannedById: guard.id, scannedByName: guard.name, createdAt: at(7, 40) } });
  await db.scan.create({ data: { logementId: logement.id, userId: awa.id, personName: awa.name, personType: "MEMBER", direction: "EXIT", result: "AUTHORIZED", scannedById: guard.id, scannedByName: guard.name, createdAt: at(17, 12) } });

  // Personnel de maison : Fatou (nounou) en service depuis 7h30
  const staff = await db.staffMember.create({
    data: { residenceId: residence.id, ownerLogementId: logement.id, name: "Fatou Nounou", phone: "+221776000106", type: "NOUNOU", qrCode: `STAFF-P${RUN % 100000}` },
  });
  await db.staffAssignment.create({ data: { staffId: staff.id, logementId: logement.id, days: "1,2,3,4,5,6", startHour: 7, endHour: 18 } });
  await db.staffHoraire.create({ data: { staffId: staff.id, logementId: logement.id, entree: at(7, 30), alerte: "[]" } });

  // ── Invitations dans les 4 états ──
  const jourDebut = at(0, 0);
  const jourFin = at(23, 59);
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Aïssatou Ba", phone: "+221771234567",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, status: "ACTIVE",
      plate: "DK-1234-AB", persons: 3, vehicleAccess: true,
      note: "Apporte le gâteau d'anniversaire", whatsappStatus: "SKIPPED",
    },
  });
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Fatou Ndiaye", phone: "+221765552211",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, usedCount: 1, status: "USED",
      entryAt: at(18, 12), exitAt: at(21, 47),
      plate: "DK-7788-CD", persons: 1, vehicleAccess: false,
    },
  });
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Omar Sy", phone: "+221780000000",
      qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: jourDebut, endAt: jourFin, maxUses: 1, status: "REVOKED",
      revokedAt: at(10, 0), note: "Finalement annulé",
    },
  });
  await db.invitation.create({
    data: {
      logementId: logement.id, guestName: "Ndèye Sow", qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
      startAt: at(18, 0, -1), endAt: at(22, 0, -1), maxUses: 1, status: "ACTIVE", // expirée → « Jamais venu »
    },
  });

  // ── Lot nominatif d'événement : 5 invités, 2 arrivés ──
  const batchId = `LOT-CAPTURE${RUN % 100000}`;
  const invitesLot = [
    { name: "Awa Ba", entry: 18, minuteEntry: 5 },
    { name: "Cheikh Sarr", entry: 18, minuteEntry: 21 },
    { name: "Mariama Kane", entry: null, minuteEntry: 0 },
    { name: "Ibra Touré", entry: null, minuteEntry: 0 },
    { name: "Sokhna Mbaye", entry: null, minuteEntry: 0 },
  ];
  for (const g of invitesLot) {
    await db.invitation.create({
      data: {
        logementId: logement.id, guestName: g.name, qrCode: codeQr(), codeSecours: secours(), type: "GUEST",
        startAt: jourDebut, endAt: jourFin, maxUses: 1, status: g.entry ? "ACTIVE" : "ACTIVE",
        entryAt: g.entry != null ? at(g.entry, g.minuteEntry) : null,
        batchId, batchLabel: "Événement du jour",
        note: "Lot nominatif d'événement",
      },
    });
  }
  // Scan de guérite correspondant aux 2 arrivés du lot (main courante cohérente)
  for (const g of invitesLot.filter((x) => x.entry != null)) {
    await db.scan.create({
      data: { logementId: logement.id, invitationId: null, personName: g.name, personType: "GUEST", direction: "ENTRY", result: "AUTHORIZED", scannedById: guard.id, scannedByName: guard.name, createdAt: at(g.entry!, g.minuteEntry) },
    });
  }

  // ── Notifications démo : 1 alerte sécurité non lue + 1 message ordinaire ──
  await db.notification.create({
    data: { userId: resident.id, title: "Alerte Mode Absent", body: "Entrée détectée alors que le Mode Absent est activé.", type: "SECURITY", read: false },
  });
  await db.notification.create({
    data: { userId: resident.id, title: "Annonce du syndic", body: "Nettoyage des parties communes samedi matin.", type: "ANNOUNCEMENT", read: false },
  });

  console.log("Seed invitations démo terminée :");
  console.log(`  Résident : ${EMAIL_RESIDENT} / ${MDP}`);
  console.log(`  Vigile   : ${EMAIL_GUARD} / ${MDP}`);
  console.log(`  Syndic   : ${EMAIL_SYNDIC} / ${MDP}`);
  console.log(`  Lot      : ${batchId}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
