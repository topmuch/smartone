import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, staffUserIdsOfResidence } from "@/lib/notify";
import { resolveResidentMemberships } from "../access";
import { requireResidentModule } from "@/core/modules";

const MAX_PHOTO_LENGTH = 500_000;

/** GET /api/app/reports — signalements créés par l'utilisateur. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "signalements");
  if (moduleError) return moduleError;

  const reports = await db.report.findMany({
    where: { authorId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { logement: true },
  });
  return jsonOk({
    reports: reports.map((r) => ({
      id: r.id,
      description: r.description,
      location: r.location,
      photo: r.photo,
      status: r.status,
      logementName: r.logement?.name ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

/** POST /api/app/reports — nouveau signalement (photo compressée optionnelle en data URL). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "signalements");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships[0];
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  let body: { photo?: string; location?: string; description?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const location = (body.location ?? "").trim();
  const description = (body.description ?? "").trim();
  const photo = typeof body.photo === "string" && body.photo.length > 0 ? body.photo : null;

  if (location.length < 2) {
    return jsonError("Indiquez le lieu du problème (ex. « Villa 12 — devant le garage »).");
  }
  if (description.length < 5) {
    return jsonError("Décrivez le problème (5 caractères minimum).");
  }
  if (photo && (!photo.startsWith("data:image/") || photo.length >= MAX_PHOTO_LENGTH)) {
    return jsonError("Photo invalide ou trop volumineuse (500 Ko maximum).");
  }

  const report = await db.report.create({
    data: {
      residenceId: membership.logement.residenceId,
      logementId: membership.logementId,
      authorId: user.id,
      description,
      location,
      photo,
      status: "RECEIVED",
    },
  });

  await notifyUsers({
    userIds: await staffUserIdsOfResidence(membership.logement.residenceId),
    title: "Nouveau signalement",
    body: `${user.name} — ${location} : ${description.slice(0, 120)}`,
    type: "REPORT",
  });

  return jsonOk(
    {
      ok: true,
      report: {
        id: report.id,
        location: report.location,
        description: report.description,
        status: report.status,
        createdAt: report.createdAt.toISOString(),
      },
    },
    201
  );
}
