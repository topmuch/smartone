import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateInvitationCode } from "@/lib/qr";
import { notifyUsers, primaryUserIdsOfLogement } from "@/lib/notify";
import { INVITATION_TYPES, SERVICE_CATEGORIES } from "@/lib/constants";
import { resolveResidentMemberships } from "../../../access";

type RouteContext = { params: Promise<{ serviceId: string }> };

function buildDate(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** POST /api/app/services/[serviceId]/book — réserve un artisan : génère un QR d'accès (invitation ARTISAN). */
export async function POST(request: Request, ctx: RouteContext) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships[0];
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  const { serviceId } = await ctx.params;
  const service = await db.service.findUnique({ where: { id: serviceId } });
  if (!service) {
    return jsonError("Service introuvable.", 404);
  }
  if (service.category !== SERVICE_CATEGORIES.ARTISAN) {
    return jsonError("Seuls les artisans peuvent être réservés.");
  }

  let body: { date?: string; timeStart?: string; timeEnd?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const date = (body.date ?? "").trim();
  const timeStart = (body.timeStart ?? "").trim();
  const timeEnd = (body.timeEnd ?? "").trim();
  if (!date || !timeStart) {
    return jsonError("Date et heure d'arrivée sont obligatoires.");
  }
  const startAt = buildDate(date, timeStart);
  if (!startAt) {
    return jsonError("Date ou horaire invalide.");
  }
  let endAt: Date;
  if (timeEnd) {
    const built = buildDate(date, timeEnd);
    if (!built) {
      return jsonError("Heure de fin invalide.");
    }
    endAt = built;
  } else {
    endAt = new Date(startAt.getTime() + 3 * 60 * 60 * 1000);
  }
  if (endAt <= startAt) {
    return jsonError("L'heure de fin doit être après l'heure d'arrivée.");
  }

  const invitation = await db.invitation.create({
    data: {
      logementId: membership.logementId,
      guestName: `${service.name} (${service.specialty ?? "Artisan"})`,
      qrCode: generateInvitationCode(),
      type: INVITATION_TYPES.ARTISAN,
      startAt,
      endAt,
      maxUses: 1,
      status: "ACTIVE",
      note: "Réservation via SmartOne Services",
    },
  });

  await notifyUsers({
    userIds: await primaryUserIdsOfLogement(membership.logementId),
    title: "Artisan réservé",
    body: `${service.name} (${service.specialty ?? "Artisan"}) est attendu le ${startAt.toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
    })} à ${startAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Un QR d'accès a été généré.`,
    type: "INVITATION",
  });

  return jsonOk(
    {
      ok: true,
      invitation: {
        id: invitation.id,
        guestName: invitation.guestName,
        qrCode: invitation.qrCode,
        type: invitation.type,
        startAt: invitation.startAt.toISOString(),
        endAt: invitation.endAt.toISOString(),
        status: invitation.status,
      },
    },
    201
  );
}
