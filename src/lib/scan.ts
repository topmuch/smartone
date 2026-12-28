import { db } from "@/lib/db";
import { parseQrPayload } from "@/lib/qr";
import { notifyUsers, primaryUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { MEMBER_TYPES, MEMBER_TYPE_LABELS, INVITATION_TYPE_LABELS } from "@/lib/constants";

export type ScanResult = {
  status: "AUTHORIZED" | "DENIED" | "EXPIRED";
  kind: "member" | "invitation" | "unknown";
  personName: string;
  personType: string; // MEMBER | GUEST | DELIVERY | ARTISAN
  memberTypeLabel?: string;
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

/**
 * Traite un scan gardien : QR personnel (SMART1|M:...), QR invitation (SMART1|I:...) ou code brut.
 * Enregistre le scan en base, déclenche les alertes réelles :
 *  - Alerte "Enfant rentré" → parents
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
        status: "DENIED",
        reason: "Cette personne n'est pas rattachée à cette résidence.",
      };
    }
    const logement = membership.logement;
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

    // Alerte "Enfant rentré" → parents (résidents principaux)
    if (membership.type === MEMBER_TYPES.ENFANT && direction === "ENTRY") {
      await notifyUsers({
        userIds: await primaryUserIdsOfLogement(logement.id),
        title: "Enfant rentré",
        body: `${user.name} vient de rentrer à la maison (${logement.name}). Scan à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} par la guérite.`,
        type: "CHILD_HOME",
      });
      alerts.push("Alerte enfant envoyée aux parents");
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

  // ── QR Maison scanné à la guérite → réservé aux membres ──
  if (parsed.kind === "house") {
    return {
      ...base,
      kind: "unknown",
      status: "DENIED",
      reason: "QR Maison réservé aux membres du logement (scannez-le depuis l'app résident).",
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
    };
  });
}
