import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { allUserIdsOfResidence, notifyUsers } from "@/lib/notify";
import { NOTIFICATION_TYPES } from "@/lib/constants";
import { requireResidenceModule } from "@/core/modules";

/** Liste des annonces de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "annonces");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const announcements = await db.announcement.findMany({
    where: { residenceId },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
  });
  return jsonOk({ announcements });
}

/** Publier une annonce + notifier tous les utilisateurs de la résidence. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "annonces");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { title?: string; content?: string; pinned?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const title = body.title?.trim();
  const content = body.content?.trim();
  if (!title || !content) return jsonError("Le titre et le contenu sont requis.");
  if (title.length > 120) return jsonError("Le titre est trop long (120 caractères max).");

  const announcement = await db.announcement.create({
    data: { residenceId, title, content, pinned: body.pinned === true },
  });

  const userIds = await allUserIdsOfResidence(residenceId);
  const excerpt = content.length > 140 ? `${content.slice(0, 140)}…` : content;
  await notifyUsers({
    userIds,
    title: `Nouvelle annonce : ${title}`,
    body: excerpt,
    type: NOTIFICATION_TYPES.ANNOUNCEMENT,
  });

  return jsonOk({ ok: true, id: announcement.id, notified: userIds.length }, 201);
}

/** Épingler / désépingler une annonce. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "annonces");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string; pinned?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id || typeof body.pinned !== "boolean") {
    return jsonError("Paramètres manquants.");
  }

  const announcement = await db.announcement.findUnique({ where: { id: body.id } });
  if (!announcement || announcement.residenceId !== residenceId) {
    return jsonError("Annonce introuvable dans votre résidence.", 404);
  }

  await db.announcement.update({ where: { id: announcement.id }, data: { pinned: body.pinned } });
  return jsonOk({ ok: true });
}

/** Supprimer une annonce. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "annonces");
  if (moduleError) return moduleError;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de l'annonce manquant.");

  const announcement = await db.announcement.findUnique({ where: { id } });
  if (!announcement || announcement.residenceId !== residenceId) {
    return jsonError("Annonce introuvable dans votre résidence.", 404);
  }

  await db.announcement.delete({ where: { id } });
  return jsonOk({ ok: true });
}
