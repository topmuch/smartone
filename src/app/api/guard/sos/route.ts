import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";

/** GET /api/guard/sos — alertes SOS de la résidence (actives d'abord, puis historique 24h). */
export async function GET() {
  const { user, error } = await requireApiUser(["GUARD", "MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte", 403);

  const alerts = await db.sosAlerte.findMany({
    where: { residenceId: user.residenceId },
    include: {
      logement: { select: { name: true } },
      author: { select: { name: true, phone: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return jsonOk({
    alerts: alerts.map((a) => ({
      id: a.id,
      logementName: a.logement.name,
      authorName: a.author.name,
      authorPhone: a.author.phone,
      message: a.message,
      statut: a.statut,
      prisEnChargePar: a.prisEnChargePar,
      prisEnChargeAt: a.prisEnChargeAt?.toISOString() ?? null,
      closedAt: a.closedAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
  });
}

/** PATCH /api/guard/sos — gardien : prise en charge ou clôture de l'alerte. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["GUARD", "MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte", 403);

  let body: { id?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id || !body.action) return jsonError("Alerte ou action manquante.");

  const alerte = await db.sosAlerte.findUnique({ where: { id: body.id } });
  if (!alerte || alerte.residenceId !== user.residenceId) return jsonError("Alerte introuvable.", 404);

  if (body.action === "take") {
    if (alerte.statut !== "ACTIVE") return jsonError("Alerte déjà prise en charge ou clôturée.");
    await db.sosAlerte.update({
      where: { id: alerte.id },
      data: { statut: "TAKEN", prisEnChargePar: user.name, prisEnChargeAt: new Date() },
    });
    await notifyUsers({
      userIds: [...new Set([...(await memberUserIdsOfLogement(alerte.logementId)), ...(await staffUserIdsOfResidence(alerte.residenceId))])],
      title: "SOS : prise en charge confirmée",
      body: `${user.name} (guérite) a confirmé la prise en charge de l'alerte SOS. Les secours / le médecin de garde sont alertés.`,
      type: "SOS",
    });
    return jsonOk({ ok: true, statut: "TAKEN" });
  }

  if (body.action === "close") {
    await db.sosAlerte.update({
      where: { id: alerte.id },
      data: { statut: "CLOSED", closedAt: new Date(), prisEnChargePar: alerte.prisEnChargePar ?? user.name },
    });
    await notifyUsers({
      userIds: [...new Set([...(await memberUserIdsOfLogement(alerte.logementId)), ...(await staffUserIdsOfResidence(alerte.residenceId))])],
      title: "SOS clôturé",
      body: `L'alerte SOS a été clôturée par ${user.name}.`,
      type: "SOS",
    });
    return jsonOk({ ok: true, statut: "CLOSED" });
  }

  return jsonError("Action inconnue (take ou close attendues).");
}
