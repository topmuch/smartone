// ─────────────────────────────────────────────────────────────
// API — MODE DÉMO (Smart Cité, principe 3) : scans simulés RÉALISTES pour les
// présentations — entrées et sorties du matin, personnel présent (entrée 7h42),
// livreur passé, enfant pas encore rentré de l'école.
// Interdit : un écran vide où tout le monde est « pas encore rentré ».
// Les scans sont horodatés ce matin (données réelles de présentation, mêmes
// tables et même journal que le flux normal — jamais de statut codé en dur).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolvePrimaryMembership } from "../access";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { isModuleActive } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { generateInvitationCode } from "@/lib/qr";

function ceJourA(heure: number, minute: number): Date {
  const d = new Date();
  d.setHours(heure, minute, 0, 0);
  return d;
}

/** POST /api/app/demo — remplit la journée du logement principal avec des
 *  scans réalistes (une seule fois : refuse si la journée est déjà remplie). */
export async function POST() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const primary = await resolvePrimaryMembership(user.id);
  if (!primary) return jsonError("Aucun logement rattaché à votre compte.", 403);
  const { logement } = primary;
  const residence = logement.residence;

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const scansDuJour = await db.scan.count({ where: { logementId: logement.id, createdAt: { gte: startOfDay } } });
  if (scansDuJour >= 4) {
    return jsonOk({
      ok: false,
      message: "La journée de votre logement est déjà remplie de scans réels — la démo n'ajoute rien pour rester honnête.",
    });
  }

  const guard = await db.user.findFirst({
    where: { residenceId: residence.id, role: "GUARD" },
    select: { id: true, name: true },
  });
  const scannedById = guard?.id ?? null;
  const scannedByName = guard?.name ?? "Guérite";

  const membres = await db.logementMember.findMany({
    where: { logementId: logement.id },
    include: { user: { select: { id: true, name: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });

  const cree: string[] = [];

  // ── Entrées / sorties du matin (membres) ──
  // Résident principal : entré à 7h12, toujours là.
  // Autres adultes : l'un entré 7h40 puis sorti 8h05 (départ travail),
  // l'autre entré 9h15. L'ENFANT : AUCUN scan → « pas encore rentré de l'école ».
  let adulteIndex = 0;
  for (const m of membres) {
    const estEnfant = m.type === "ENFANT";
    if (estEnfant) continue; // l'enfant n'est pas encore rentré — voulu
    const scanBase = {
      logementId: logement.id,
      userId: m.userId,
      personName: m.user.name,
      personType: "MEMBER" as const,
      result: "AUTHORIZED" as const,
      scannedById,
      scannedByName,
    };
    if (adulteIndex === 0) {
      await db.scan.create({ data: { ...scanBase, direction: "ENTRY", createdAt: ceJourA(7, 12) } });
      cree.push(`${m.user.name} entré(e) à 7h12`);
    } else if (adulteIndex === 1) {
      await db.scan.create({ data: { ...scanBase, direction: "ENTRY", createdAt: ceJourA(7, 40) } });
      await db.scan.create({ data: { ...scanBase, direction: "EXIT", createdAt: ceJourA(8, 5) } });
      cree.push(`${m.user.name} entré(e) à 7h40, sorti(e) à 8h05`);
    } else {
      await db.scan.create({ data: { ...scanBase, direction: "ENTRY", createdAt: ceJourA(9, 15) } });
      cree.push(`${m.user.name} entré(e) à 9h15`);
    }
    adulteIndex += 1;
  }

  // ── Personnel présent : entrée de service à 7h42 (StaffHoraire + scan guérite) ──
  // Mode démo conforme aux modules : le segment personnel n'est simulé que si le
  // module « Personnel de maison » est actif pour cette résidence.
  const personnelActif = await isModuleActive(residenceOrgKey(residence.id), "personnel");
  const assignments = personnelActif
    ? await db.staffAssignment.findMany({
        where: { logementId: logement.id },
        include: { staff: true },
      })
    : [];
  let staffIndex = 0;
  for (const a of assignments) {
    if (!a.staff.active || a.staff.retiredAt) continue;
    const entree = staffIndex === 0 ? ceJourA(7, 42) : ceJourA(8, 10);
    const horaire = await db.staffHoraire.create({
      data: { staffId: a.staffId, logementId: logement.id, entree, alerte: "[]" },
    });
    await db.scan.create({
      data: {
        logementId: logement.id,
        personName: a.staff.name,
        personType: "STAFF",
        direction: "ENTRY",
        result: "AUTHORIZED",
        scannedById,
        scannedByName,
        createdAt: entree,
      },
    });
    if (staffIndex === 1) {
      // La deuxième personne de maison a déjà terminé un passage du matin.
      await db.staffHoraire.update({
        where: { id: horaire.id },
        data: { sortie: ceJourA(11, 30) },
      });
      await db.scan.create({
        data: {
          logementId: logement.id,
          personName: a.staff.name,
          personType: "STAFF",
          direction: "EXIT",
          result: "AUTHORIZED",
          scannedById,
          scannedByName,
          createdAt: ceJourA(11, 30),
        },
      });
    }
    cree.push(`${a.staff.name} (personnel) ${staffIndex === 1 ? "en service 8h10 → 11h30" : "en service depuis 7h42"}`);
    staffIndex += 1;
  }

  // ── Livreur passé ce matin (invitation utilisée, 1 entrée + 1 sortie) ──
  // Le segment livreur n'est simulé que si le module « Invitations & visiteurs » est actif.
  if (await isModuleActive(residenceOrgKey(residence.id), "invitations")) {
  const livraison = await db.invitation.create({
    data: {
      logementId: logement.id,
      guestName: "Livreur Yassine (pharmacie)",
      qrCode: generateInvitationCode(),
      codeSecours: String(100_000 + Math.floor(Math.random() * 900_000)),
      type: "DELIVERY",
      startAt: ceJourA(11, 0),
      endAt: ceJourA(11, 30),
      maxUses: 1,
      usedCount: 1,
      status: "USED",
      note: "QR livreur — accès limité à la porte",
      entryAt: ceJourA(11, 5),
      exitAt: ceJourA(11, 20),
      whatsappStatus: "NONE",
    },
  });
  await db.scan.create({
    data: { logementId: logement.id, invitationId: livraison.id, personName: livraison.guestName, personType: "DELIVERY", direction: "ENTRY", result: "AUTHORIZED", scannedById, scannedByName, createdAt: ceJourA(11, 5) },
  });
  await db.scan.create({
    data: { logementId: logement.id, invitationId: livraison.id, personName: livraison.guestName, personType: "DELIVERY", direction: "EXIT", result: "AUTHORIZED", scannedById, scannedByName, createdAt: ceJourA(11, 20) },
  });
  cree.push("Livreur passé 11h05 → 11h20 (accès porte)");
  }

  await journalCiteEvent({
    residenceId: residence.id,
    residenceName: residence.name,
    direction: "EVENT",
    sujetType: "MEMBER",
    sujetId: logement.id,
    personName: `Mode démo — ${cree.length} événements simulés`,
    scannerUserId: user.id,
    scannerName: user.name,
    method: "SYSTEM",
    result: "ACCEPTED",
    reason: CITE_EVENT_REASONS.DEMO_SIMULATION,
  });

  const enfants = membres.filter((m) => m.type === "ENFANT").map((m) => m.user.name);

  return jsonOk({
    ok: true,
    cree,
    message:
      `Journée démo générée : ${cree.length} événements réalistes.` +
      (enfants.length > 0 ? ` ${enfants.join(", ")} n'est pas encore rentré(e) de l'école — l'alerte partira au vrai scan du portail.` : ""),
  });
}
