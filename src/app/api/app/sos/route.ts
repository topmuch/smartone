import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { presenceOfMembers } from "@/lib/scan";
import { sendSms, isSmsConfigured } from "@/lib/whatsapp";
import { SOS_TYPE_LABELS } from "@/lib/constants";

/** GET /api/app/sos — alerte active éventuelle + historique de mes logements. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const alerts = await db.sosAlerte.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return jsonOk({
    alerts: alerts.map((a) => ({
      id: a.id,
      logementName: a.logement.name,
      statut: a.statut,
      message: a.message,
      prisEnChargePar: a.prisEnChargePar,
      createdAt: a.createdAt.toISOString(),
      closedAt: a.closedAt?.toISOString() ?? null,
    })),
  });
}

/** POST /api/app/sos — déclencher une alerte SOS V3 (santé, discret, agression, incendie). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  let body: { message?: string; logementId?: string; type?: string; position?: string; gps?: { lat?: number; lng?: number } } = {};
  try {
    body = await request.json();
  } catch {
    // corps optionnel
  }

  const type = ["SANTE", "DISCRET", "AGRESSION", "INCENDIE"].includes(body.type ?? "") ? body.type! : "SANTE";

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const logement =
    (body.logementId && memberships.find((m) => m.logementId === body.logementId)?.logement) ||
    memberships.find((m) => m.isPrimary)?.logement ||
    memberships[0]?.logement;
  if (!logement) return jsonError("Aucun logement rattaché.", 403);

  // Une seule alerte active à la fois par logement
  const existing = await db.sosAlerte.findFirst({ where: { logementId: logement.id, statut: { in: ["ACTIVE", "TAKEN"] } } });
  if (existing) return jsonOk({ ok: true, id: existing.id, alreadyActive: true });

  // Position exacte : GPS navigateur si capté, sinon villa + zone de la résidence
  const gpsUrl = body.gps?.lat != null && body.gps?.lng != null
    ? `https://maps.google.com/?q=${body.gps.lat},${body.gps.lng}`
    : null;
  const exactPosition = body.position?.trim() || null;

  const alerte = await db.sosAlerte.create({
    data: {
      residenceId: logement.residenceId,
      logementId: logement.id,
      authorId: user.id,
      message: body.message?.trim() || null,
      type,
      position: exactPosition,
    },
  });

  // Contexte : qui est à la maison maintenant (membres présents + personnel en service)
  const presence = await presenceOfMembers(logement.id);
  const homeMembers = presence.filter((p) => p.status === "HOME").map((p) => p.name);
  const openStaff = await db.staffHoraire.findMany({
    where: { logementId: logement.id, sortie: null },
    include: { staff: { select: { name: true, type: true } } },
  });
  const staffNames = openStaff.map((h) => `${h.staff.name}`);

  const gps = logement.latitude != null && logement.longitude != null
    ? `https://maps.google.com/?q=${logement.latitude},${logement.longitude}`
    : gpsUrl;
  const location = [
    exactPosition ? `Position exacte : ${exactPosition} (${logement.name})` : `Position : ${logement.name}, ${logement.residence.name} (${logement.residence.neighborhood})`,
    gps ? `GPS : ${gps}` : null,
    `Adresse : ${logement.residence.address}`,
  ].filter(Boolean).join(" — ");

  const typeLabel = SOS_TYPE_LABELS[type] ?? "SOS";
  const contextParts = [
    `${typeLabel} déclenché par ${user.name} (${logement.name}).`,
    type === "DISCRET" ? "Alerte silencieuse — pas de son, la victime peut être sous contrainte." : null,
    homeMembers.length ? `Personnes à la maison : ${homeMembers.join(", ")}.` : "Aucun membre détecté à la maison.",
    staffNames.length ? `Personnel présent : ${staffNames.join(", ")}.` : null,
    body.message?.trim() ? `Contexte : ${body.message.trim()}` : null,
    location,
  ].filter(Boolean);
  const context = contextParts.join("\n");

  // Destinataires : sécurité (gardiens + syndic), membres principaux + tous membres du logement
  const recipients = [...new Set([...(await staffUserIdsOfResidence(logement.residenceId)), ...(await memberUserIdsOfLogement(logement.id))])];
  await notifyUsers({
    userIds: recipients.filter((id) => id !== user.id),
    title: `${typeLabel} — ${logement.name}`,
    body: context,
    type: "SOS",
  });

  // Médecin de garde rattaché : notification in-app via son compte SmartOne (Service.userId)
  // et SMS réel vers son numéro via l'opérateur SMS configuré.
  const doctor = await db.service.findFirst({
    where: { category: "DOCTOR", isOnDuty: true, available: true },
    include: { user: { select: { id: true, name: true } } },
  });
  if (doctor) {
    const doctorMessage = `SOS Santé — ${logement.name} (${logement.residence.name})\n${user.name} a déclenché une alerte.\n${location}\nPersonnes à la maison : ${homeMembers.length ? homeMembers.join(", ") : "aucune détectée"}.\nAppelez ou rejoignez la résidence sans délai.`;
    const doctorUserIds = doctor.userId && doctor.userId !== user.id ? [doctor.userId] : [];
    if (doctorUserIds.length > 0) {
      await notifyUsers({
        userIds: doctorUserIds,
        title: `SOS — ${logement.name}`,
        body: context,
        type: "SOS",
      });
    }
    if (isSmsConfigured() && doctor.phone) {
      const sms = await sendSms(doctor.phone, doctorMessage);
      if (!sms.ok) console.error("[sos] SMS médecin de garde non envoyé:", sms.error);
    }
    await notifyUsers({
      userIds: recipients.filter((id) => id !== user.id),
      title: "Médecin de garde alerté",
      body: `Dr ${doctor.name} — ${doctor.specialty ?? "généraliste"} — ${doctor.phone} (${doctor.zone}).${doctorUserIds.length > 0 ? " Il a été notifié dans l'app et par SMS." : isSmsConfigured() ? " Il a été alerté par SMS." : ""}`,
      type: "SOS",
    });
  }

  return jsonOk({ ok: true, id: alerte.id, notifiedCount: recipients.length }, 201);
}
