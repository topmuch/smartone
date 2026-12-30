import { db } from "@/lib/db";
import { parseQrPayload } from "@/lib/qr";
import { notifyUsers, primaryUserIdsOfLogement, staffUserIdsOfResidence, memberUserIdsOfLogement } from "@/lib/notify";
import { MEMBER_TYPES, MEMBER_TYPE_LABELS, INVITATION_TYPE_LABELS, STAFF_TYPE_LABELS } from "@/lib/constants";

export type ScanResult = {
  status: "AUTHORIZED" | "DENIED" | "EXPIRED";
  kind: "member" | "invitation" | "reservation" | "staff" | "cours" | "commande" | "evenement" | "unknown";
  personName: string;
  personType: string; // MEMBER | GUEST | DELIVERY | ARTISAN | AMENITY | STAFF | LESSON | COMMANDE | EVENT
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
      return { ...base, kind: "member", status: "DENIED", reason: "QR non reconnu comme résident de cette résidence." };
    }
    const membership = user.memberships.find((m) => m.logement.residenceId === residenceId);
    if (!membership) {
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

  // ── QR invitation (invité / livreur / artisan) ───────────
  if (parsed.kind === "invitation") {
    const invitation = await db.invitation.findUnique({
      where: { qrCode: parsed.code },
      include: { logement: { include: { residence: true } } },
    });
    if (!invitation || invitation.logement.residenceId !== residenceId) {
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        reason: "Invitation inconnue dans cette résidence.",
      };
    }
    const logement = invitation.logement;
    const expired = invitation.endAt < now || invitation.status === "EXPIRED" || invitation.status === "REVOKED";
    const exhausted = invitation.usedCount >= invitation.maxUses || invitation.status === "USED";
    const notYetValid = invitation.startAt > now;

    if (logement.qrSuspended) {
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
      };
    }

    if (invitation.status === "REVOKED") {
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: "Invitation révoquée par le résident.",
      };
    }
    if (expired) {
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
      };
    }
    if (notYetValid) {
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
      };
    }
    if (exhausted) {
      return {
        ...base,
        kind: "invitation",
        status: "DENIED",
        personName: invitation.guestName,
        personType: invitation.type,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: "QR déjà utilisé (usage unique épuisé).",
      };
    }

    // Autorisé → enregistrement + consommation de l'usage
    const usedCount = invitation.usedCount + 1;
    await db.invitation.update({
      where: { id: invitation.id },
      data: { usedCount, status: usedCount >= invitation.maxUses ? "USED" : "ACTIVE" },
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

    const alerts: string[] = [];

    // QR livreur 15 min à usage unique consommé → prévenir le résident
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
        body: `Tentative d'entrée sur ${logement.name} (Mode Absent actif) : ${invitation.guestName} — invitation ${INVITATION_TYPE_LABELS[invitation.type] ?? invitation.type.toLowerCase()} refusée d'office ? Non : QR valide admis, vérifiez.`,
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
      reason:
        invitation.type === "DELIVERY"
          ? "QR livreur 15 min — usage unique consommé."
          : `${INVITATION_TYPE_LABELS[invitation.type] ?? "Invité"} autorisé jusqu'à ${invitation.endAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.`,
      alerts,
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
  if (parsed.kind === "staff") {
    const staff = await db.staffMember.findUnique({
      where: { qrCode: parsed.code },
      include: { assignments: { include: { logement: { include: { residence: true } } } } },
    });
    if (!staff || !staff.active || staff.residenceId !== residenceId) {
      return { ...base, kind: "staff", personType: "STAFF", status: "DENIED", reason: "Personnel inconnu ou désactivé dans cette résidence." };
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
    const currentHour = now.getHours() + now.getMinutes() / 60;
    // On choisit le logement rattaché prévu aujourd'hui (sinon le premier)
    const assignment =
      staff.assignments.find((a) => a.days.split(",").map(Number).includes(todayDow)) ?? staff.assignments[0] ?? null;
    if (!assignment) {
      return { ...base, kind: "staff", personType: "STAFF", status: "DENIED", personName: staff.name, reason: "Ce membre du personnel n'est rattaché à aucun logement." };
    }
    const logement = assignment.logement;
    const planned = assignment.days.split(",").map(Number).includes(todayDow);
    const alerts: string[] = [];

    if (direction === "ENTRY") {
      // Clôt un éventuel service encore ouvert (oubli de sortie)
      const open = await db.staffHoraire.findFirst({
        where: { staffId: staff.id, sortie: null },
        orderBy: { entree: "desc" },
      });
      if (open) {
        await db.staffHoraire.update({ where: { id: open.id }, data: { sortie: now } });
      }
      const horaire = await db.staffHoraire.create({
        data: {
          staffId: staff.id,
          logementId: logement.id,
          entree: now,
          alerte: JSON.stringify(planned ? [] : ["JOUR_NON_PREVU"]),
        },
      });
      if (!planned) {
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : jour non prévu",
          body: `${staff.name} (${STAFF_TYPE_LABELS[staff.type] ?? staff.type}) est entré aujourd'hui alors qu'il n'est pas prévu au planning de ${logement.name}.`,
          type: "STAFF",
        });
        alerts.push("Alerte : jour non prévu au planning");
      }
      if (currentHour < assignment.startHour - 0.5) {
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : arrivée très en avance",
          body: `${staff.name} est entré à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} alors que le service commence à ${assignment.startHour}h.`,
          type: "STAFF",
        });
        alerts.push("Arrivée très en avance");
      }
      if (currentHour > assignment.endHour) {
        await db.staffHoraire.update({
          where: { id: horaire.id },
          data: { alerte: JSON.stringify(planned ? ["HORS_HORAIRE"] : ["JOUR_NON_PREVU", "HORS_HORAIRE"]) },
        });
        await notifyUsers({
          userIds: await memberUserIdsOfLogement(logement.id),
          title: "Personnel : entrée hors horaire",
          body: `${staff.name} est entré à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}, après la fin du service prévu (${assignment.endHour}h) pour ${logement.name}.`,
          type: "STAFF",
        });
        alerts.push("Entrée après l'horaire autorisé");
      }
      return {
        ...base,
        kind: "staff",
        personType: "STAFF",
        status: "AUTHORIZED",
        personName: staff.name,
        logementName: logement.name,
        residenceName: logement.residence.name,
        neighborhood: logement.residence.neighborhood,
        reason: `Début de service enregistré à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.`,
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
    if (currentHour > assignment.endHour) {
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(logement.id),
        title: "Personnel : sortie après l'horaire",
        body: `${staff.name} est sorti à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} après l'heure autorisée (${assignment.endHour}h) pour ${logement.name}.`,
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
          ...(currentHour > assignment.endHour ? ["HORS_HORAIRE"] : []),
        ]),
      },
    });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(logement.id),
      title: "Service terminé",
      body: `${staff.name} est parti à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} — temps passé : ${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}.`,
      type: "STAFF",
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

/** Statut de présence d'un membre : dernier scan du jour. ENTRY → À la maison, EXIT → Absent. */
export async function presenceOfMembers(logementId: string) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const members = await db.logementMember.findMany({
    where: { logementId },
    include: { user: true },
  });
  const scans = await db.scan.findMany({
    where: { logementId, userId: { not: null }, createdAt: { gte: startOfDay }, direction: { in: ["ENTRY", "EXIT"] }, result: "AUTHORIZED" },
    orderBy: { createdAt: "desc" },
  });
  return members.map((member) => {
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
