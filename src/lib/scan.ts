import { db } from "@/lib/db";
import { parseQrPayload } from "@/lib/qr";
import { notifyUsers, primaryUserIdsOfLogement, staffUserIdsOfResidence, memberUserIdsOfLogement, syndicUserIdsOfResidence } from "@/lib/notify";
import { MEMBER_TYPES, MEMBER_TYPE_LABELS, INVITATION_TYPE_LABELS, INVITATION_TYPE_RULES, STAFF_TYPE_LABELS } from "@/lib/constants";
import { journalCiteEvent } from "@/lib/cite-journal";
import { normalizeName } from "@/lib/utils";

export type ScanResult = {
  status: "AUTHORIZED" | "DENIED" | "EXPIRED";
  kind: "member" | "invitation" | "reservation" | "staff" | "cours" | "commande" | "evenement" | "unknown";
  personName: string;
  personType: string; // MEMBER | GUEST | FAMILLE | DELIVERY | ARTISAN | AMENITY | STAFF | LESSON | COMMANDE | EVENT
  memberTypeLabel?: string;
  civility?: string | null; // civilité pour l'accueil vocal : MME | MR
  logementName: string;
  residenceName: string;
  neighborhood: string;
  direction: "ENTRY" | "EXIT";
  reason?: string;
  alerts?: string[];
  avatarColor?: string;
  scanId?: string;
  time: string;
  /** Détails de l'invitation affichés au vigile : règle du type, plaque,
   *  nombre de personnes, véhicule, note, téléphone du résident (technicien). */
  inviteMeta?: InviteMeta | null;
};

export type InviteMeta = {
  typeLabel: string;
  accessRule: string;
  /** Technicien : le vigile doit appeler le résident avant de laisser entrer. */
  requireCallResident: boolean;
  hostName: string | null;
  hostPhone: string | null;
  guestPhone: string | null;
  plate: string | null;
  persons: number;
  vehicleAccess: boolean;
  note: string | null;
  /** Le code de secours (6 chiffres) a été utilisé à la place du QR. */
  codeSecoursUsed?: boolean;
  /** Accès véhicule activé sans plaque saisie → « Plaque à vérifier à l'entrée ». */
  plateMissing?: boolean;
  entryAt: string | null;
  exitAt: string | null;
};

const AVATAR_COLORS = ["#065f46", "#b45309", "#7c2d12", "#4c1d95", "#155e75", "#9d174d"];

/** Âge en années révolues à partir d'une date de naissance. */
function ageOf(dateNaissance: Date): number {
  const now = new Date();
  let age = now.getFullYear() - dateNaissance.getFullYear();
  const m = now.getMonth() - dateNaissance.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dateNaissance.getDate())) age -= 1;
  return age;
}

/** Point 6 — un refus à la guérite est une alerte sécurité CRITIQUE : rare, rouge,
 *  elle reste jusqu'à lecture. Les événements ordinaires ne créent jamais d'alerte. */
async function alerteRefusGuerite(logementId: string, titre: string, corps: string) {
  try {
    await notifyUsers({ userIds: await primaryUserIdsOfLogement(logementId), title: titre, body: corps, type: "SECURITY" });
  } catch {
    // jamais bloquant
  }
}

/**
 * Traite un scan gardien : QR personnel (SMART1|M:...), QR invitation (SMART1|I:...) ou code brut.
 * Enregistre le scan en base, déclenche les alertes réelles :
 *  - Alerte "Enfant rentré" → parents (immédiate, dès que l'enfant passe le portail)
 *  - Règle de sortie accompagnée : un enfant sans l'âge ne sort JAMAIS seul →
 *    sortie bloquée + liste des accompagnants autorisés + alerte aux parents
 *  - Mode Absent actif → alerte sécurité + résidents
 */
export async function processScan(params: {
  rawCode: string;
  direction: "ENTRY" | "EXIT";
  guardId: string;
  guardName: string;
  residenceId: string;
}): Promise<ScanResult> {
  const { rawCode, direction, guardId, guardName, residenceId } = params;
  const parsed = parseQrPayload(rawCode);
  const now = new Date();

  const base = {
    kind: "unknown" as const,
    personName: "Inconnu",
    personType: "MEMBER",
    logementName: "—",
    residenceName: "—",
    neighborhood: "—",
    direction,
    time: now.toISOString(),
  };

  // ── QR personnel d'un membre ─────────────────────────────
  if (parsed.kind === "member") {
    const user = await db.user.findUnique({
      where: { id: parsed.id },
      include: { memberships: { include: { logement: { include: { residence: true } } } } },
    });
    if (!user || user.role !== "RESIDENT") {
      await journalCiteEvent({ residenceId, residenceName: "", direction, sujetType: "MEMBER", sujetId: parsed.id, personName: "Inconnu", scannerUserId: guardId, scannerName: guardName, result: "REFUSED", reason: "QR non reconnu comme résident" });
      return { ...base, kind: "member", status: "DENIED", reason: "QR non reconnu comme résident de cette résidence." };
    }
    const membership = user.memberships.find((m) => m.logement.residenceId === residenceId);
    if (!membership) {
      await journalCiteEvent({ residenceId, residenceName: "", direction, sujetType: "MEMBER", sujetId: parsed.id, personName: user.name, scannerUserId: guardId, scannerName: guardName, result: "REFUSED", reason: "Personne non rattachée à cette résidence" });
      void syndicUserIdsOfResidence(residenceId).then((ids) =>
        ids.length
          ? notifyUsers({ userIds: ids, title: "QR étranger refusé à la guérite", body: `${user.name} a présenté un QR d'une autre résidence. Refusé à l'entrée.`, type: "SECURITY" })
          : undefined
      ).catch(() => undefined);
      return {
        ...base,
        kind: "member",
        personName: user.name,
        civility: user.civility,
        status: "DENIED",
        reason: "Cette personne n'est pas rattachée à cette résidence.",
      };
    }
    const logement = membership.logement;
    if (logement.qrSuspended) {
      const scanRefused = await db.scan.create({
        data: {
          logementId: logement.id,
          userId: user.id,
          personName: user.name,
          personType: "MEMBER",
          direction,
          result: "DENIED",
          scannedById: guardId,
          scannedByName: guardName,
        },
      });
      await journalCiteEvent({ residenceId, residenceName: logement.residence.name, direction, sujetType: "MEMBER", sujetId: user.id, personName: user.name, scannerUserId: guardId, scannerName: guardName, result: "REFUSED", reason: "Logement suspendu par le syndic" });
      void alerteRefusGuerite(logement.id, "Personne refusée à la guérite", `${user.name} — accès suspendu par le syndic pour ${logement.name} (scan ${direction === "ENTRY" ? "entrée" : "sortie"} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}).`);
      return {
        ...base,
        kind: "member",
        personName: user.name,
        civility: user.civility,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        status: "DENIED",
        reason: "Accès suspendu par le syndic pour ce logement — contactez la résidence.",
        scanId: scanRefused.id,
      };
    }
    // ── Règle de sortie accompagnée (sécurité des enfants) ──
    // Un enfant qui scanne son badge pour SORTIR SEUL alors qu'il n'en a pas
    // l'âge (mineur, ou sortie seule non autorisée par les parents) : la sortie
    // est BLOQUÉE, le gardien voit la liste des accompagnants autorisés
    // (« Sortie autorisée uniquement avec M. Diallo ou Nounou Fatou ») et les
    // parents reçoivent une alerte immédiate.
    if (membership.type === MEMBER_TYPES.ENFANT && direction === "EXIT") {
      const age = membership.dateNaissance ? ageOf(membership.dateNaissance) : null;
      const peutSortirSeul = membership.sortieSeuleAutorisee || (age !== null && age >= 18);
      if (!peutSortirSeul) {
        // Accompagnants autorisés : adultes du logement + personnel de maison.
        const accompagnants = await db.logementMember.findMany({
          where: {
            logementId: logement.id,
            type: { in: [MEMBER_TYPES.RESIDENT, MEMBER_TYPES.CONJOINT, MEMBER_TYPES.PERSONNEL] },
          },
          include: { user: { select: { name: true, civility: true } } },
        });
        const noms = accompagnants.map((a) => {
          const civ = a.user.civility === "MME" ? "Mme " : a.user.civility === "MR" ? "M. " : "";
          return `${civ}${a.user.name}`;
        });
        const liste = noms.length > 0
          ? noms.slice(0, 4).join(", ").replace(/, ([^,]*)$/, " ou $1")
          : "un adulte du logement";
        const scanBloque = await db.scan.create({
          data: {
            logementId: logement.id,
            userId: user.id,
            personName: user.name,
            personType: "MEMBER",
            direction,
            result: "DENIED",
            scannedById: guardId,
            scannedByName: guardName,
          },
        });
        const heureLabel = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
        await notifyUsers({
          userIds: await primaryUserIdsOfLogement(logement.id),
          title: "Tentative de sortie bloquée",
          body: `${user.name} a tenté de SORTIR SEUL(E) à ${heureLabel} — sortie bloquée par la guérite. Sortie autorisée uniquement avec ${liste}.`,
          type: "SECURITY",
        });
        await journalCiteEvent({ residenceId, residenceName: logement.residence.name, direction, sujetType: "MEMBER", sujetId: user.id, personName: user.name, scannerUserId: guardId, scannerName: guardName, result: "REFUSED", reason: `Sortie seule bloquée — autorisée uniquement avec ${liste}` });
        return {
          ...base,
          kind: "member",
          personName: user.name,
          civility: user.civility,
          logementName: logement.name,
          residenceName: logement.residence.name,
          neighborhood: logement.residence.neighborhood,
          status: "DENIED",
          reason: `Sortie autorisée uniquement avec ${liste}.`,
          alerts: [
            `Enfant sans autorisation de sortie seule${age !== null ? ` (${age} ans)` : ""} — parents alertés.`,
          ],
          scanId: scanBloque.id,
        };
      }
    }

    const scan = await db.scan.create({
      data: {
        logementId: logement.id,
        userId: user.id,
        personName: user.name,
        personType: "MEMBER",
        direction,
        result: "AUTHORIZED",
        scannedById: guardId,
        scannedByName: guardName,
      },
    });
    await journalCiteEvent({ residenceId, residenceName: logement.residence.name, direction, sujetType: "MEMBER", sujetId: user.id, personName: user.name, scannerUserId: guardId, scannerName: guardName, result: "ACCEPTED" });

    const alerts: string[] = [];

    // Alerte "Enfant rentré" IMMÉDIATE → parents (résidents principaux) :
    // dès que l'enfant rentre de l'école et passe le portail, Web Push réel.
    if (membership.type === MEMBER_TYPES.ENFANT && direction === "ENTRY") {
      const ef = user.civility === "MME" ? "e" : ""; // accord rentré(e)
      await notifyUsers({
        userIds: await primaryUserIdsOfLogement(logement.id),
        title: "Enfant rentré",
        body: `${user.name} est rentré${ef} de l'école et vient de passer le portail (${logement.name}) — scan à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} par la guérite.`,
        type: "CHILD_HOME",
      });
      alerts.push(`Alerte enfant envoyée aux parents (${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })})`);
    }

    // Mode Absent actif → toute entrée déclenche une alerte sécurité + résidents
    if (logement.absenceActive && direction === "ENTRY") {
      await notifyUsers({
        userIds: [
          ...(await primaryUserIdsOfLogement(logement.id)),
          ...(await staffUserIdsOfResidence(residenceId)),
        ],
        title: "Alerte Mode Absent",
        body: `Entrée détectée sur ${logement.name} alors que le Mode Absent est activé : ${user.name}.`,
        type: "SECURITY",
      });
      alerts.push("Mode Absent actif : alerte sécurité envoyée");
    }

    return {
      ...base,
      kind: "member",
      status: "AUTHORIZED",
      personName: user.name,
      civility: user.civility,
      memberTypeLabel: MEMBER_TYPE_LABELS[membership.type] ?? "Membre",
      logementName: logement.name,
      residenceName: logement.residence.name,
      neighborhood: logement.residence.neighborhood,
      avatarColor: AVATAR_COLORS[user.id.charCodeAt(0) % AVATAR_COLORS.length],
      alerts,
      scanId: scan.id,
    };
  }

  // ── QR invitation (invité / famille / livreur / technicien) OU code de secours ──
  // Le code de secours à 6 chiffres suit EXACTEMENT les mêmes règles que le QR :
  // usage unique (1 entrée + 1 sortie), même fenêtre horaire, révocation identique.
  const rawTrim = rawCode.trim();
  const codeSecoursUtilise = parsed.kind === "unknown" && /^\d{6}$/.test(rawTrim);
  if (parsed.kind === "invitation" || codeSecoursUtilise) {
    const invitationInclude = { logement: { include: { residence: true } } } as const;
    const invitation = codeSecoursUtilise
      ? await db.invitation.findFirst({ where: { codeSecours: rawTrim, logement: { residenceId } }, include: invitationInclude })
      : await db.invitation.findUnique({ where: { qrCode: parsed.kind === "invitation" ? parsed.code : "" }, include: invitationInclude });
    if (!invitation || invitation.logement.residenceId !== residenceId) {
      // Code de secours inconnu : aucun logement rattaché, donc pas de ligne de
      // journal possible (le journal est rattaché à un logement) — refus sec.
      if (codeSecoursUtilise) {
        return {
          ...base,
          kind: "invitation",
          status: "DENIED",
          reason: "Code de secours inconnu dans cette résidence.",
        };
      }
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        reason: "Invitation inconnue dans cette résidence.",
      };
    }
    const logement = invitation.logement;
    const expired = invitation.endAt < now || invitation.status === "EXPIRED";
    const notYetValid = invitation.startAt > now;

    /** Journalise un refus d'invitation (preuve anti-fraude, même journal que les scans)
     *  + alerte sécurité critique au résident (point 6 : « personne refusée à la guérite »). */
    const journalRefus = async (result: "DENIED" | "EXPIRED", inv: NonNullable<typeof invitation>, motif: string) => {
      const refused = await db.scan.create({
        data: {
          logementId: logement.id,
          invitationId: inv.id,
          personName: inv.guestName,
          personType: inv.type,
          direction,
          result,
          scannedById: guardId,
          scannedByName: guardName,
        },
      });
      await journalCiteEvent({
        residenceId,
        residenceName: logement.residence.name,
        direction,
        sujetType: "INVITE",
        sujetId: inv.id,
        personName: inv.guestName,
        scannerUserId: guardId,
        scannerName: guardName,
        result: "REFUSED",
        reason: motif,
      });
      const sensLabel = direction === "ENTRY" ? "entrée" : "sortie";
      void alerteRefusGuerite(
        logement.id,
        "Personne refusée à la guérite",
        `${inv.guestName} (${INVITATION_TYPE_LABELS[inv.type] ?? "invité"} pour ${logement.name}) — refus ${sensLabel} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} : ${motif}`
      );
      return refused;
    };

    const inviteMeta = await buildInviteMeta(invitation, codeSecoursUtilise);

    if (logement.qrSuspended) {
      await journalRefus("DENIED", invitation, "Logement suspendu par le syndic");
      return {
        ...base,
        kind: "invitation",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        status: "DENIED",
        reason: "Accès suspendu par le syndic pour ce logement — contactez la résidence.",
        inviteMeta,
      };
    }

    if (invitation.status === "REVOKED") {
      await journalRefus("DENIED", invitation, "QR révoqué par le résident");
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: "❌ QR révoqué par le résident",
        inviteMeta,
      };
    }
    if (expired) {
      await journalRefus("EXPIRED", invitation, `Invitation expirée le ${invitation.endAt.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`);
      return {
        ...base,
        kind: "invitation",
        status: "EXPIRED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `Invitation expirée le ${invitation.endAt.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}.`,
        inviteMeta,
      };
    }
    if (notYetValid) {
      await journalRefus("DENIED", invitation, `Invitation pas encore valide — début le ${invitation.startAt.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`);
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `Invitation pas encore valide — début le ${invitation.startAt.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}.`,
        inviteMeta,
      };
    }

    // ── Usage unique : 1 ENTRÉE + 1 SORTIE maximum, fenêtre horaire stricte ──
    if (direction === "ENTRY" && invitation.entryAt) {
      await journalRefus("DENIED", invitation, `QR déjà utilisé — entrée déjà enregistrée à ${invitation.entryAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} (usage unique)`);
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `QR déjà utilisé — entrée déjà enregistrée à ${invitation.entryAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} (usage unique).`,
        inviteMeta,
      };
    }
    if (direction === "EXIT" && !invitation.entryAt) {
      await journalRefus("DENIED", invitation, "Sortie impossible — aucune entrée enregistrée pour ce QR");
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: "Sortie impossible — aucune entrée enregistrée pour ce QR.",
        inviteMeta,
      };
    }
    if (direction === "EXIT" && invitation.exitAt) {
      await journalRefus("DENIED", invitation, `Usage unique épuisé — entrée ${invitation.entryAt?.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} et sortie ${invitation.exitAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} déjà enregistrées`);
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `QR déjà utilisé — entrée ${invitation.entryAt?.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} et sortie ${invitation.exitAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} déjà enregistrées (usage unique épuisé).`,
        inviteMeta,
      };
    }

    // Autorisé → mise à jour entrée/sortie + enregistrement du scan.
    await db.invitation.update({
      where: { id: invitation.id },
      data: direction === "ENTRY"
        ? { entryAt: now, usedCount: 1 }
        : { exitAt: now, status: "USED" },
    });
    const scan = await db.scan.create({
      data: {
        logementId: logement.id,
        invitationId: invitation.id,
        personName: invitation.guestName,
        personType: invitation.type,
        direction,
        result: "AUTHORIZED",
        scannedById: guardId,
        scannedByName: guardName,
      },
    });
    await journalCiteEvent({ residenceId, residenceName: logement.residence.name, direction, sujetType: "INVITE", sujetId: invitation.id, personName: invitation.guestName, scannerUserId: guardId, scannerName: guardName, result: "ACCEPTED" });

    const alerts: string[] = [];

    // QR livreur consommé → prévenir le résident
    if (invitation.type === "DELIVERY") {
      await notifyUsers({
        userIds: await primaryUserIdsOfLogement(logement.id),
        title: "Livreur reçu",
        body: `${invitation.guestName} a été admis à la guérite pour ${logement.name}.`,
        type: "INVITATION",
      });
    }
    if (logement.absenceActive) {
      await notifyUsers({
        userIds: [
          ...(await primaryUserIdsOfLogement(logement.id)),
          ...(await staffUserIdsOfResidence(residenceId)),
        ],
        title: "Alerte Mode Absent",
        body: `Entrée sur ${logement.name} alors que le Mode Absent est activé : ${invitation.guestName}. Vérifiez si ce visiteur est attendu.`,
        type: "SECURITY",
      });
      alerts.push("Mode Absent actif : alerte sécurité envoyée");
    }

    return {
      ...base,
      kind: "invitation",
      status: "AUTHORIZED",
      personName: invitation.guestName,
      personType: invitation.type,
      logementName: logement.name,
      residenceName: logement.residence.name,
      neighborhood: logement.residence.neighborhood,
      avatarColor: AVATAR_COLORS[invitation.id.charCodeAt(0) % AVATAR_COLORS.length],
      reason: direction === "ENTRY"
        ? `${INVITATION_TYPE_LABELS[invitation.type] ?? "Invité"} autorisé — fin de fenêtre à ${invitation.endAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Pensez au scan de SORTIE.`
        : `Sortie enregistrée — merci et bonne route.`,
      alerts,
      inviteMeta,
      scanId: scan.id,
    };
  }

  // ── QR réservation d'espace commun (piscine, tennis…) ──
  if (parsed.kind === "reservation") {
    const reservation = await db.reservation.findUnique({
      where: { qrCode: parsed.code },
      include: { espace: { include: { residence: true } }, logement: true },
    });
    if (!reservation || reservation.espace.residenceId !== residenceId) {
      return { ...base, kind: "reservation", personType: "AMENITY", status: "DENIED", reason: "Réservation inconnue dans cette résidence." };
    }
    const today = now.toISOString().slice(0, 10);
    if (reservation.date !== today) {
      return {
        ...base,
        kind: "reservation",
        personType: "AMENITY",
        status: reservation.date > today ? "DENIED" : "EXPIRED",
        personName: reservation.espace.name,
        logementName: reservation.logement.name,
        residenceName: reservation.espace.residence.name,
        neighborhood: reservation.espace.residence.neighborhood,
        reason: reservation.date > today
          ? `Réservation pour le ${reservation.date} — pas encore valide.`
          : `Réservation du ${reservation.date} — date dépassée.`,
      };
    }
    if (reservation.statut === "CANCELLED" || reservation.statut === "MISSED") {
      return { ...base, kind: "reservation", personType: "AMENITY", status: "DENIED", personName: reservation.espace.name, logementName: reservation.logement.name, residenceName: reservation.espace.residence.name, neighborhood: reservation.espace.residence.neighborhood, reason: "Réservation annulée." };
    }
    if (reservation.statut === "WAITLIST") {
      return { ...base, kind: "reservation", personType: "AMENITY", status: "DENIED", personName: reservation.espace.name, logementName: reservation.logement.name, residenceName: reservation.espace.residence.name, neighborhood: reservation.espace.residence.neighborhood, reason: "Vous êtes en liste d'attente sur ce créneau." };
    }
    if (reservation.checkedIn) {
      return { ...base, kind: "reservation", personType: "AMENITY", status: "DENIED", personName: reservation.espace.name, logementName: reservation.logement.name, residenceName: reservation.espace.residence.name, neighborhood: reservation.espace.residence.neighborhood, reason: "QR déjà scanné à l'entrée de l'espace." };
    }
    await db.reservation.update({ where: { id: reservation.id }, data: { checkedIn: true, statut: "USED" } });
    await db.reservationScan.create({
      data: { reservationId: reservation.id, scannedById: guardId, scannedByName: guardName },
    });
    return {
      ...base,
      kind: "reservation",
      personType: "AMENITY",
      status: "AUTHORIZED",
      personName: reservation.espace.name,
      logementName: reservation.logement.name,
      residenceName: reservation.espace.residence.name,
      neighborhood: reservation.espace.residence.neighborhood,
      reason: `Créneau ${Math.floor(reservation.startMin / 60)}h${String(reservation.startMin % 60).padStart(2, "0")} — ${Math.floor(reservation.endMin / 60)}h${String(reservation.endMin % 60).padStart(2, "0")}`,
      scanId: reservation.id,
    };
  }

  // ── QR personnel de maison (entrée / sortie de service) ──
  // Point 20 : horaires à la MINUTE avec tolérance réglable (30 min avant et
  // après sans alerte), alerte douce au-delà, refus UNIQUEMENT hors jours
  // autorisés (sauf « jour exceptionnel ») ou la nuit. Chaque entrée/sortie
  // alimente la ligne Scan (main courante) ET le journal infalsifiable.
  if (parsed.kind === "staff") {
    const staff = await db.staffMember.findUnique({
      where: { qrCode: parsed.code },
      include: {
        assignments: { include: { logement: { include: { residence: true } } } },
        exceptions: true,
      },
    });
    if (!staff || staff.residenceId !== residenceId) {
      // Carte inconnue (employé retiré définitivement ou QR falsifié) : refus journalisé.
      await journalCiteEvent({
        residenceId, residenceName: "", direction, sujetType: "STAFF", sujetId: parsed.code,
        personName: "Carte personnel inconnue", scannerUserId: guardId, scannerName: guardName,
        result: "REFUSED", reason: "Carte personnel inconnue dans cette résidence",
      });
      return { ...base, kind: "staff", personType: "STAFF", status: "DENIED", reason: "❌ Personnel inconnu dans cette résidence — carte retirée ou falsifiée." };
    }
    if (!staff.active) {
      // Point 18 : une carte suspendue ou d'un ancien employé ne passe JAMAIS la guérite.
      const logementRef = staff.assignments[0]?.logement ?? null;
      if (logementRef) {
        await db.scan.create({
          data: { logementId: logementRef.id, personName: staff.name, personType: "STAFF", direction, result: "DENIED", scannedById: guardId, scannedByName: guardName },
        });
        void alerteRefusGuerite(logementRef.id, "Personnel refusé à la guérite", `${staff.name} (${STAFF_TYPE_LABELS[staff.type] ?? staff.type}) a présenté une carte ${staff.retiredAt ? "RETIRÉE" : "SUSPENDUE"} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} — accès bloqué.`);
      }
      await journalCiteEvent({
        residenceId, residenceName: logementRef?.residence.name ?? "", direction, sujetType: "STAFF", sujetId: staff.id,
        personName: staff.name, scannerUserId: guardId, scannerName: guardName,
        result: "REFUSED", reason: staff.retiredAt ? "Carte retirée (personnel sorti)" : "Carte suspendue par le résident",
      });
      return {
        ...base,
        kind: "staff",
        personType: "STAFF",
        personName: staff.name,
        status: "DENIED",
        reason: staff.retiredAt
          ? "❌ Carte retirée — ce membre du personnel a quitté la maison, sa carte n'est plus valable."
          : "❌ Carte suspendue par le résident — accès bloqué.",
      };
    }
    const staffSuspended = staff.assignments.some((a) => a.logement.qrSuspended);
    if (staffSuspended) {
      return {
        ...base,
        kind: "staff",
        personType: "STAFF",
        personName: staff.name,
        status: "DENIED",
        reason: "Accès suspendu par le syndic pour le logement concerné — contactez la résidence.",
      };
    }
    const todayDow = now.getDay() === 0 ? 7 : now.getDay(); // 1 = lundi
    const currentMin = now.getHours() * 60 + now.getMinutes();
    const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    // Jour exceptionnel : un samedi ponctuel autorisé (ou horaire décalé) sans toucher au planning permanent.
    const exception = staff.exceptions.find((e) => e.date === todayISO) ?? null;
    // On choisit le logement rattaché prévu aujourd'hui (sinon le premier)
    const assignment =
      staff.assignments.find((a) => a.days.split(",").map(Number).includes(todayDow)) ?? staff.assignments[0] ?? null;
    if (!assignment) {
      return { ...base, kind: "staff", personType: "STAFF", status: "DENIED", personName: staff.name, reason: "Ce membre du personnel n'est rattaché à aucun logement." };
    }
    const logement = assignment.logement;
    const planned = assignment.days.split(",").map(Number).includes(todayDow) || Boolean(exception);
    // Fenêtre du jour en MINUTES : exception (heures décalées) ou planning permanent.
    const startMin = exception ? exception.startMin : assignment.startHour * 60 + assignment.startMinute;
    const endMin = exception ? exception.endMin : assignment.endHour * 60 + assignment.endMinute;
    const tolBefore = exception ? 30 : Math.max(0, assignment.toleranceBefore);
    const tolAfter = exception ? 30 : Math.max(0, assignment.toleranceAfter);
    const heureFmt = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
    const heureNow = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    const alerts: string[] = [];
    const scanRow = (result: "AUTHORIZED" | "DENIED") =>
      db.scan.create({
        data: { logementId: logement.id, personName: staff.name, personType: "STAFF", direction, result, scannedById: guardId, scannedByName: guardName },
      });

    if (direction === "ENTRY") {
      // ── Refus 1 : jour non prévu au planning (sauf jour exceptionnel) ──
      if (!planned) {
        await scanRow("DENIED");
        await journalCiteEvent({
          residenceId, residenceName: logement.residence.name, direction, sujetType: "STAFF", sujetId: staff.id,
          personName: staff.name, scannerUserId: guardId, scannerName: guardName,
          result: "REFUSED", reason: `Jour non prévu au planning (${logement.name})`,
        });
        void alerteRefusGuerite(logement.id, "Personnel refusé à la guérite", `${staff.name} (${STAFF_TYPE_LABELS[staff.type] ?? staff.type}) a été refusé à ${heureNow} : jour non prévu au planning de ${logement.name}. Pour autoriser ce jour ponctuel, ajoutez un « jour exceptionnel » dans Mon personnel.`);
        return {
          ...base,
          kind: "staff",
          personType: "STAFF",
          personName: staff.name,
          logementName: logement.name,
          residenceName: logement.residence.name,
          neighborhood: logement.residence.neighborhood,
          status: "DENIED",
          reason: `Refusé : jour non prévu au planning de ${logement.name} (${STAFF_TYPE_LABELS[staff.type] ?? staff.type}). Le résident peut autoriser ce jour ponctuel avec un « jour exceptionnel ».`,
        };
      }
      // ── Refus 2 : la nuit (si le planning est un service de jour) ──
      const serviceDeNuit = startMin >= 22 * 60 || endMin <= 5 * 60;
      if (!serviceDeNuit && (currentMin < 5 * 60 || currentMin >= 22 * 60)) {
        await scanRow("DENIED");
        await journalCiteEvent({
          residenceId, residenceName: logement.residence.name, direction, sujetType: "STAFF", sujetId: staff.id,
          personName: staff.name, scannerUserId: guardId, scannerName: guardName,
          result: "REFUSED", reason: "Horaire de nuit non autorisé",
        });
        void alerteRefusGuerite(logement.id, "Personnel refusé à la guérite", `${staff.name} a présenté sa carte à ${heureNow} (nuit) — service prévu de ${heureFmt(startMin)} à ${heureFmt(endMin)} pour ${logement.name}.`);
        return {
          ...base,
          kind: "staff",
          personType: "STAFF",
          personName: staff.name,
          logementName: logement.name,
          residenceName: logement.residence.name,
          neighborhood: logement.residence.neighborhood,
          status: "DENIED",
          reason: `Refusé : service de nuit — cette carte est valable de ${heureFmt(startMin)} à ${heureFmt(endMin)}.`,
        };
      }
      // Clôt un éventuel service encore ouvert (oubli de sortie)
      const open = await db.staffHoraire.findFirst({
        where: { staffId: staff.id, sortie: null },
        orderBy: { entree: "desc" },
      });
      if (open) {
        await db.staffHoraire.update({ where: { id: open.id }, data: { sortie: now } });
      }
      // ── Tolérance réglable : ±tolérance sans alerte, alerte douce au-delà ──
      const alerteCodes: string[] = [];
      let retard = 0;
      if (currentMin > startMin + tolBefore) {
        retard = currentMin - startMin;
        alerteCodes.push("RETARD");
      } else if (currentMin < startMin - tolBefore) {
        alerteCodes.push("ARRIVEE_EN_AVANCE");
      }
      if (currentMin > endMin) alerteCodes.push("HORS_HORAIRE");
      const horaire = await db.staffHoraire.create({
        data: { staffId: staff.id, logementId: logement.id, entree: now, alerte: JSON.stringify(alerteCodes) },
      });
      if (alerteCodes.includes("ARRIVEE_EN_AVANCE")) {
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : arrivée en avance",
          body: `${staff.name} est entré à ${heureNow}, avant la fenêtre autorisée (${heureFmt(startMin)} ±${tolBefore} min) pour ${logement.name}. Entrée tolérée.`,
          type: "STAFF",
        });
        alerts.push("Arrivée en avance (tolérée)");
      }
      if (alerteCodes.includes("RETARD")) {
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : arrivée en retard",
          body: `${staff.name} est entré à ${heureNow} — retard de ${retard} min sur l'horaire prévu (${heureFmt(startMin)}) pour ${logement.name}.`,
          type: "STAFF",
        });
        alerts.push(`Retard de ${retard} min`);
      }
      if (alerteCodes.includes("HORS_HORAIRE")) {
        // Point 6 : entrée du personnel hors horaire = alerte sécurité critique (rouge, jusqu'à lecture).
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : entrée hors horaire",
          body: `${staff.name} est entré à ${heureNow}, après la fin du service prévu (${heureFmt(endMin)}) pour ${logement.name}.`,
          type: "SECURITY",
        });
        alerts.push("Entrée après l'horaire autorisé");
      }
      await scanRow("AUTHORIZED");
      await journalCiteEvent({
        residenceId, residenceName: logement.residence.name, direction, sujetType: "STAFF", sujetId: staff.id,
        personName: staff.name, scannerUserId: guardId, scannerName: guardName,
        result: "ACCEPTED",
        reason: alerteCodes.length ? `Entrée ${alerteCodes.join(" + ")}` : undefined,
      });
      return {
        ...base,
        kind: "staff",
        personType: "STAFF",
        status: "AUTHORIZED",
        personName: staff.name,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `Début de service enregistré à ${heureNow}${retard ? ` — retard de ${retard} min` : ""}.`,
        alerts,
        scanId: horaire.id,
      };
    }

    // Direction EXIT
    const open = await db.staffHoraire.findFirst({
      where: { staffId: staff.id, sortie: null },
      orderBy: { entree: "desc" },
    });
    if (!open) {
      await scanRow("DENIED");
      await journalCiteEvent({
        residenceId, residenceName: logement.residence.name, direction, sujetType: "STAFF", sujetId: staff.id,
        personName: staff.name, scannerUserId: guardId, scannerName: guardName,
        result: "REFUSED", reason: "Sortie sans entrée enregistrée",
      });
      return {
        ...base,
        kind: "staff",
        personType: "STAFF",
        status: "DENIED",
        personName: staff.name,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: "Aucun début de service enregistré — scannez l'entrée d'abord.",
      };
    }
    const minutes = Math.max(1, Math.round((now.getTime() - open.entree.getTime()) / 60000));
    const alertes2: string[] = [];
    if (currentMin > endMin + tolAfter) {
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(logement.id),
        title: "Personnel : sortie après l'horaire",
        body: `${staff.name} est sorti à ${heureNow}, au-delà de la tolérance (${heureFmt(endMin)} +${tolAfter} min) pour ${logement.name}.`,
        type: "STAFF",
      });
      alertes2.push("Sortie après l'horaire autorisé");
    }
    await db.staffHoraire.update({
      where: { id: open.id },
      data: {
        sortie: now,
        alerte: JSON.stringify([
          ...JSON.parse(open.alerte || "[]"),
          ...(currentMin > endMin + tolAfter ? ["HORS_HORAIRE"] : []),
        ]),
      },
    });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(logement.id),
      title: "Service terminé",
      body: `${staff.name} est parti à ${heureNow} — temps passé : ${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}.`,
      type: "STAFF",
    });
    await scanRow("AUTHORIZED");
    await journalCiteEvent({
      residenceId, residenceName: logement.residence.name, direction, sujetType: "STAFF", sujetId: staff.id,
      personName: staff.name, scannerUserId: guardId, scannerName: guardName,
      result: "ACCEPTED",
      reason: `Sortie — service de ${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`,
    });
    return {
      ...base,
      kind: "staff",
      personType: "STAFF",
      status: "AUTHORIZED",
      personName: staff.name,
      logementName: logement.name,
      residenceName: logement.residence.name,
      neighborhood: logement.residence.neighborhood,
      reason: `Fin de service enregistrée — durée ${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}.`,
      alerts: alertes2,
      scanId: open.id,
    };
  }

  // ── QR accès visiteur prof / cours à domicile ──
  if (parsed.kind === "cours") {
    const coursRes = await db.coursReservation.findUnique({
      where: { qrCode: parsed.code },
      include: { prestataire: true, logement: { include: { residence: true } } },
    });
    if (!coursRes || coursRes.logement.residenceId !== residenceId) {
      return { ...base, kind: "cours", personType: "LESSON", status: "DENIED", reason: "Réservation de cours inconnue dans cette résidence." };
    }
    const today = now.toISOString().slice(0, 10);
    if (coursRes.date !== today || coursRes.statut !== "CONFIRMED") {
      return {
        ...base,
        kind: "cours",
        personType: "LESSON",
        status: coursRes.date < today || coursRes.statut !== "CONFIRMED" ? "EXPIRED" : "DENIED",
        personName: coursRes.prestataire.name,
        logementName: coursRes.logement.name,
        residenceName: coursRes.logement.residence.name,
        neighborhood: coursRes.logement.residence.neighborhood,
        reason: coursRes.date > today
          ? `Cours prévu le ${coursRes.date} — QR pas encore valide.`
          : "Réservation de cours déjà passée ou annulée.",
      };
    }
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(coursRes.logement.id),
      title: "Prof à la guérite",
      body: `${coursRes.prestataire.name} est arrivé pour le cours de ${coursRes.logement.name} (${Math.floor(coursRes.startMin / 60)}h${String(coursRes.startMin % 60).padStart(2, "0")}).`,
      type: "LESSON",
    });
    return {
      ...base,
      kind: "cours",
      personType: "LESSON",
      status: "AUTHORIZED",
      personName: coursRes.prestataire.name,
      logementName: coursRes.logement.name,
      residenceName: coursRes.logement.residence.name,
      neighborhood: coursRes.logement.residence.neighborhood,
      reason: "Accès visiteur autorisé pour le cours.",
      scanId: coursRes.id,
    };
  }

  // ── QR Maison scanné à la guérite → réservé aux membres ──
  if (parsed.kind === "house") {
    return {
      ...base,
      kind: "unknown",
      status: "DENIED",
      reason: "QR Maison réservé aux membres du logement (scannez-le depuis l'app résident).",
    };
  }

  // ── QR livreur marketplace (commande payée) ─────────────
  if (parsed.kind === "commande") {
    const commande = await db.commande.findUnique({
      where: { deliveryQrToken: parsed.code },
      include: {
        boutique: { select: { name: true } },
        logement: { include: { residence: true } },
        lignes: true,
      },
    });
    if (!commande || commande.residenceId !== residenceId) {
      return { ...base, kind: "commande", personType: "COMMANDE", status: "DENIED", reason: "Commande inconnue dans cette résidence." };
    }
    if (commande.statut === "ANNULEE") {
      return { ...base, kind: "commande", personType: "COMMANDE", status: "DENIED", personName: commande.boutique.name, logementName: commande.logement.name, residenceName: commande.logement.residence.name, neighborhood: commande.logement.residence.neighborhood, reason: "Commande annulée." };
    }
    if (commande.statut === "LIVREE") {
      return { ...base, kind: "commande", personType: "COMMANDE", status: "EXPIRED", personName: commande.boutique.name, logementName: commande.logement.name, residenceName: commande.logement.residence.name, neighborhood: commande.logement.residence.neighborhood, reason: `Commande déjà livrée le ${commande.deliveredAt?.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }) ?? "—"}.` };
    }
    if (["A_CONFIRMER", "PAYEE", "EN_PREPARATION", "PRETE"].includes(commande.statut)) {
      // Premier scan à l'entrée → commande en livraison + notification résident
      const itemsText = commande.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ");
      await db.commande.update({ where: { id: commande.id }, data: { statut: "EN_LIVRAISON" } });
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(commande.logementId),
        title: "Livraison en route",
        body: `Le livreur de ${commande.boutique.name} vient d'être admis à la guérite pour ${commande.logement.name} (${itemsText}). Statut : en livraison.`,
        type: "MARKETPLACE",
        push: true,
      });
      return {
        ...base,
        kind: "commande",
        personType: "COMMANDE",
        status: "AUTHORIZED",
        personName: `Livraison ${commande.boutique.name}`,
        logementName: commande.logement.name,
        residenceName: commande.logement.residence.name,
        neighborhood: commande.logement.residence.neighborhood,
        reason: `Livreur admis — ${itemsText}. Statut : en livraison vers ${commande.logement.name}.`,
        scanId: commande.id,
      };
    }
    // statut EN_LIVRAISON → confirmation de livraison à la villa
    await db.commande.update({ where: { id: commande.id }, data: { statut: "LIVREE", deliveredAt: now } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(commande.logementId),
      title: "Commande livrée",
      body: `${commande.boutique.name} : votre commande a été livrée à ${commande.logement.name}.`,
      type: "MARKETPLACE",
      push: true,
    });
    return {
      ...base,
      kind: "commande",
      personType: "COMMANDE",
      status: "AUTHORIZED",
      personName: `Livraison ${commande.boutique.name}`,
      logementName: commande.logement.name,
      residenceName: commande.logement.residence.name,
      neighborhood: commande.logement.residence.neighborhood,
      reason: "Livraison confirmée à la villa. Statut : livrée.",
      scanId: commande.id,
    };
  }

  // ── QR d'entrée événement (EVR-…) ─────────────────────────
  if (parsed.kind === "evenement") {
    const inscription = await db.evenementInscription.findUnique({
      where: { qrCode: parsed.code },
      include: {
        user: { select: { name: true } },
        evenement: { include: { residence: { select: { name: true, neighborhood: true } } } },
      },
    });
    if (!inscription || inscription.evenement.residenceId !== residenceId) {
      return { ...base, kind: "evenement", personType: "EVENT", status: "DENIED", reason: "Inscription événement inconnue dans cette résidence." };
    }
    const ev = inscription.evenement;
    if (ev.statut === "CANCELLED") {
      return { ...base, kind: "evenement", personType: "EVENT", status: "DENIED", personName: inscription.user.name, logementName: ev.location, residenceName: ev.residence.name, neighborhood: ev.residence.neighborhood, reason: `« ${ev.title} » a été annulé.` };
    }
    if (inscription.attended) {
      return { ...base, kind: "evenement", personType: "EVENT", status: "EXPIRED", personName: inscription.user.name, logementName: ev.location, residenceName: ev.residence.name, neighborhood: ev.residence.neighborhood, reason: `QR déjà scanné pour « ${ev.title} ».` };
    }
    await db.evenementInscription.update({ where: { id: inscription.id }, data: { attended: true } });
    return {
      ...base,
      kind: "evenement",
      personType: "EVENT",
      status: "AUTHORIZED",
      personName: inscription.user.name,
      logementName: ev.location,
      residenceName: ev.residence.name,
      neighborhood: ev.residence.neighborhood,
      reason: `Entrée validée pour « ${ev.title} » — ${ev.date} ${Math.floor(ev.startMin / 60)}h${String(ev.startMin % 60).padStart(2, "0")}.`,
      scanId: inscription.id,
    };
  }

  return { ...base, kind: "unknown", status: "DENIED", reason: "Code non reconnu par SmartOne." };
}

/** Détails d'invitation pour l'écran du vigile : règle du type, plaque, nombre
 *  de personnes, véhicule, note, téléphone du résident (règle technicien). */
async function buildInviteMeta(
  invitation: {
    id: string;
    logementId: string;
    guestName: string;
    phone: string | null;
    type: string;
    plate: string | null;
    persons: number;
    vehicleAccess: boolean;
    note: string | null;
    entryAt: Date | null;
    exitAt: Date | null;
  },
  codeSecoursUsed: boolean
): Promise<InviteMeta> {
  const primary = await db.logementMember.findFirst({
    where: { logementId: invitation.logementId, isPrimary: true },
    include: { user: { select: { name: true, phone: true } } },
  });
  return {
    typeLabel: INVITATION_TYPE_LABELS[invitation.type] ?? "Invité",
    accessRule: INVITATION_TYPE_RULES[invitation.type] ?? "",
    requireCallResident: invitation.type === "ARTISAN",
    hostName: primary?.user.name ?? null,
    hostPhone: primary?.user.phone ?? null,
    guestPhone: invitation.phone,
    plate: invitation.plate,
    persons: invitation.persons,
    vehicleAccess: invitation.vehicleAccess,
    plateMissing: invitation.vehicleAccess && !invitation.plate,
    note: invitation.note,
    codeSecoursUsed,
    entryAt: invitation.entryAt?.toISOString() ?? null,
    exitAt: invitation.exitAt?.toISOString() ?? null,
  };
}

/** Statut de présence d'un membre : dernier scan du jour. ENTRY → À la maison, EXIT → Absent.
 *  Principe « une seule source de vérité » : un membre de type PERSONNEL déjà déclaré
 *  dans Mon personnel (même nom ou même téléphone) n'apparaît qu'une fois — via sa
 *  carte permanente du personnel, pas en doublon dans la liste des membres. */
export async function presenceOfMembers(logementId: string) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const members = await db.logementMember.findMany({
    where: { logementId },
    include: { user: true },
  });
  // Déduplication avec Mon personnel : nom normalisé ou téléphone commun.
  const assignments = await db.staffAssignment.findMany({
    where: { logementId },
    include: { staff: { select: { name: true, phone: true } } },
  });
  const staffNoms = new Set(assignments.map((a) => normalizeName(a.staff.name)));
  const staffPhones = new Set(assignments.map((a) => (a.staff.phone ?? "").replace(/\D/g, "")).filter(Boolean));
  const membersFiltres = members.filter((m) => {
    if (m.type !== MEMBER_TYPES.PERSONNEL) return true;
    if (m.user.phone && staffPhones.has(m.user.phone.replace(/\D/g, ""))) return false;
    return !staffNoms.has(normalizeName(m.user.name));
  });
  const scans = await db.scan.findMany({
    where: { logementId, userId: { not: null }, createdAt: { gte: startOfDay }, direction: { in: ["ENTRY", "EXIT"] }, result: "AUTHORIZED" },
    orderBy: { createdAt: "desc" },
  });
  return membersFiltres.map((member) => {
    const last = scans.find((s) => s.userId === member.userId);
    return {
      memberId: member.id,
      userId: member.userId,
      name: member.user.name,
      type: member.type,
      isPrimary: member.isPrimary,
      photo: member.user.photo,
      status: last ? (last.direction === "ENTRY" ? "HOME" : "AWAY") : "UNKNOWN",
      lastScanAt: last?.createdAt.toISOString() ?? null,
      lastDirection: last?.direction ?? null,
      // Sécurité des enfants — sortie accompagnée :
      dateNaissance: member.dateNaissance?.toISOString() ?? null,
      sortieSeuleAutorisee: member.sortieSeuleAutorisee,
    };
  });
}

export type PresenceStaff = {
  staffId: string;
  name: string;
  type: string;
  photo: string | null;
  /** HOME = service en cours (entré, pas encore sorti) · AWAY = sorti aujourd'hui
   *  · UNKNOWN = pas encore rentré aujourd'hui. */
  status: "HOME" | "AWAY" | "UNKNOWN";
  /** Début du service en cours (HOME) — affiché « à la maison depuis 8h03 ». */
  sinceAt: string | null;
  /** Dernier mouvement du jour (entrée ou sortie) — affiché « sorti(e) à 17h12 ». */
  lastScanAt: string | null;
};

/**
 * Présence du personnel de maison d'un logement, déduite des scans de guérite
 * (StaffHoraire : entrée/sortie de service) — « Ma maison en direct ».
 */
export async function presenceOfStaffForLogement(logementId: string): Promise<PresenceStaff[]> {
  const assignments = await db.staffAssignment.findMany({
    where: { logementId },
    include: { staff: true },
  });
  if (assignments.length === 0) return [];
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const staffIds = [...new Set(assignments.map((a) => a.staffId))];
  const horaires = await db.staffHoraire.findMany({
    where: { staffId: { in: staffIds }, entree: { gte: startOfDay } },
    orderBy: { entree: "desc" },
  });
  const seen = new Map<string, PresenceStaff>();
  for (const a of assignments) {
    if (seen.has(a.staffId)) continue;
    const last = horaires.find((h) => h.staffId === a.staffId) ?? null;
    const status: PresenceStaff["status"] = !last ? "UNKNOWN" : last.sortie ? "AWAY" : "HOME";
    seen.set(a.staffId, {
      staffId: a.staff.id,
      name: a.staff.name,
      type: a.staff.type,
      photo: a.staff.photo,
      status,
      sinceAt: status === "HOME" ? (last?.entree.toISOString() ?? null) : null,
      lastScanAt: last ? (last.sortie ?? last.entree).toISOString() : null,
    });
  }
  return [...seen.values()];
}
