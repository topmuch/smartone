import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { REPORT_STATUS_LABELS, NOTIFICATION_TYPES } from "@/lib/constants";
import { requireResidenceModule } from "@/core/modules";

const VALID_STATUSES = ["RECEIVED", "IN_PROGRESS", "RESOLVED"];

/** Liste des signalements de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "signalements");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const reports = await db.report.findMany({
    where: { residenceId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      location: true,
      description: true,
      photo: true,
      status: true,
      createdAt: true,
      author: { select: { name: true } },
      logement: { select: { name: true } },
    },
  });
  return jsonOk({ reports });
}

/** Faire évoluer le statut d'un signalement + notifier l'auteur. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "signalements");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string; status?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id || !body.status) return jsonError("Paramètres manquants.");
  if (!VALID_STATUSES.includes(body.status)) return jsonError("Statut invalide.", 400);

  const report = await db.report.findUnique({ where: { id: body.id } });
  if (!report || report.residenceId !== residenceId) {
    return jsonError("Signalement introuvable dans votre résidence.", 404);
  }

  if (report.status === body.status) {
    return jsonError(`Ce signalement est déjà « ${REPORT_STATUS_LABELS[body.status]} ».`, 400);
  }

  await db.report.update({ where: { id: report.id }, data: { status: body.status } });

  const label = REPORT_STATUS_LABELS[body.status] ?? body.status;
  await notifyUsers({
    userIds: [report.authorId],
    title: `Votre signalement est passé à « ${label} »`,
    body: `Signalement « ${report.location} » : le syndic a mis à jour son statut. Merci de votre vigilance.`,
    type: NOTIFICATION_TYPES.REPORT,
  });

  return jsonOk({ ok: true, status: body.status });
}
