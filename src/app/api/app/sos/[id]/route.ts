import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";

/** GET /api/app/sos/[id] — statut en direct de l'alerte. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const alerte = await db.sosAlerte.findUnique({ where: { id }, include: { logement: { select: { name: true } } } });
  if (!alerte || !logementIds.includes(alerte.logementId)) return jsonError("Alerte introuvable.", 404);

  return jsonOk({
    alerte: {
      id: alerte.id,
      logementName: alerte.logement.name,
      statut: alerte.statut,
      prisEnChargePar: alerte.prisEnChargePar,
      prisEnChargeAt: alerte.prisEnChargeAt?.toISOString() ?? null,
      closedAt: alerte.closedAt?.toISOString() ?? null,
      createdAt: alerte.createdAt.toISOString(),
    },
  });
}

/** PATCH /api/app/sos/[id] — l'auteur annule l'alerte (fausse alerte / situation résolue). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  let body: { action?: string } = {};
  try {
    body = await request.json();
  } catch {
    // ignore
  }
  if (body.action !== "cancel") return jsonError("Action invalide.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const alerte = await db.sosAlerte.findUnique({ where: { id } });
  if (!alerte || !logementIds.includes(alerte.logementId)) return jsonError("Alerte introuvable.", 404);
  if (alerte.statut === "TAKEN") return jsonError("Alerte déjà prise en charge par la sécurité — contactez la guérite.");

  await db.sosAlerte.update({ where: { id }, data: { statut: "CLOSED", closedAt: new Date() } });
  await notifyUsers({
    userIds: [...new Set([...(await staffUserIdsOfResidence(alerte.residenceId)), ...(await memberUserIdsOfLogement(alerte.logementId))])],
    title: "SOS annulé",
    body: `L'alerte SOS de ${alerte.id.slice(0, 6).toUpperCase()} (${user.name}) a été annulée par le résident.`,
    type: "SOS",
  });

  return jsonOk({ ok: true });
}
