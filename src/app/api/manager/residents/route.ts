import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";

/** Liste des résidents (en attente + rattachés) de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const membershipInclude = {
    memberships: {
      where: { logement: { residenceId } },
      select: { logementId: true, type: true, isPrimary: true, logement: { select: { name: true } } },
    },
  };

  const [pending, residents] = await Promise.all([
    db.user.findMany({
      where: { isVerified: false, memberships: { some: { logement: { residenceId } } } },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, phone: true, isVerified: true, createdAt: true, ...membershipInclude },
    }),
    db.user.findMany({
      where: { memberships: { some: { logement: { residenceId } } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, phone: true, isVerified: true, createdAt: true, ...membershipInclude },
    }),
  ]);

  return jsonOk({ pending, residents });
}

/**
 * Actions sur un résident :
 *  - validate : vérifier le compte + notification
 *  - reject   : retirer les rattachements de la résidence ; supprimer le compte s'il devient orphelin
 *  - verify / unverify : bascule manuelle de la vérification
 */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { userId?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const userId = body.userId;
  const action = body.action;
  if (!userId || !action) return jsonError("Paramètres manquants.");

  const target = await db.user.findUnique({
    where: { id: userId },
    include: { memberships: { include: { logement: { select: { residenceId: true } } } } },
  });
  if (!target) return jsonError("Résident introuvable.", 404);

  const inResidence = target.memberships.some((m) => m.logement.residenceId === residenceId);
  if (!inResidence) {
    return jsonError("Ce résident n'appartient pas à votre résidence.", 403);
  }

  if (action === "validate") {
    if (target.isVerified) return jsonError("Ce compte est déjà validé.", 400);
    await db.user.update({ where: { id: userId }, data: { isVerified: true } });
    await notifyUsers({
      userIds: [userId],
      title: "Votre compte a été validé par le syndic",
      body: "Bienvenue ! Vous pouvez désormais utiliser toutes les fonctionnalités SmartOne.",
      type: "INFO",
    });
    return jsonOk({ ok: true, action });
  }

  if (action === "reject") {
    await db.logementMember.deleteMany({ where: { userId, logement: { residenceId } } });
    const remaining = await db.logementMember.count({ where: { userId } });
    if (remaining === 0) {
      // Compte orphelin : suppression complète (sessions, notifications, signalements)
      await db.$transaction([
        db.session.deleteMany({ where: { userId } }),
        db.notification.deleteMany({ where: { userId } }),
        db.report.deleteMany({ where: { authorId: userId } }),
        db.user.delete({ where: { id: userId } }),
      ]);
    }
    return jsonOk({ ok: true, action, accountDeleted: remaining === 0 });
  }

  if (action === "verify" || action === "unverify") {
    await db.user.update({ where: { id: userId }, data: { isVerified: action === "verify" } });
    return jsonOk({ ok: true, action });
  }

  return jsonError("Action inconnue.", 400);
}

/** Retirer un membre d'un logement précis de la résidence. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const params = new URL(request.url).searchParams;
  const userId = params.get("userId");
  const logementId = params.get("logementId");
  if (!userId || !logementId) return jsonError("Paramètres userId et logementId requis.");

  const logement = await db.logement.findUnique({ where: { id: logementId } });
  if (!logement || logement.residenceId !== residenceId) {
    return jsonError("Logement introuvable dans votre résidence.", 404);
  }

  const membership = await db.logementMember.findUnique({
    where: { userId_logementId: { userId, logementId } },
  });
  if (!membership) return jsonError("Ce membre n'est pas rattaché à ce logement.", 404);

  await db.logementMember.delete({ where: { id: membership.id } });
  return jsonOk({ ok: true });
}
