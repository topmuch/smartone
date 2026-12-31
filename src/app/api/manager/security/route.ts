import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireResidenceModule } from "@/core/modules";

/**
 * GET /api/manager/security?month=YYYY-MM — rapport sécurité mensuel AUTO :
 * entrées (scans), véhicules reconnus/inconnus, incidents, SOS, temps moyen de prise en charge.
 */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "securite");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const month = new URL(request.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return jsonError("Mois invalide (YYYY-MM).");

  const start = new Date(`${month}-01T00:00:00.000Z`);
  const end = new Date(start.getTime());
  end.setUTCMonth(end.getUTCMonth() + 1);

  const [scans, secEvenements, sosAlertes] = await Promise.all([
    db.scan.findMany({
      where: { logement: { residenceId: user.residenceId }, createdAt: { gte: start, lt: end }, result: "AUTHORIZED" },
      select: { direction: true, personType: true },
    }),
    db.securiteEvenement.findMany({
      where: { residenceId: user.residenceId, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    db.sosAlerte.findMany({
      where: { residenceId: user.residenceId, createdAt: { gte: start, lt: end } },
    }),
  ]);

  const portailEvents = await db.maisonEvenement.count({
    where: { residenceId: user.residenceId, createdAt: { gte: start, lt: end }, deviceType: "PORTAIL" },
  });

  const entries = scans.filter((s) => s.direction === "ENTRY").length;
  const exits = scans.filter((s) => s.direction === "EXIT").length;
  const vehiculesReconnus = secEvenements.filter((e) => e.type === "VEHICULE_RECONNU").length;
  const vehiculesInconnus = secEvenements.filter((e) => e.type === "VEHICULE_INCONNU").length;
  const incidents = secEvenements.filter((e) => e.statut === "ALERTE").length;
  const incidentsTraites = secEvenements.filter((e) => e.statut === "TRAITE").length;

  // Temps moyen de prise en charge SOS (prise en charge - création)
  const taken = sosAlertes.filter((s) => s.prisEnChargeAt != null);
  const avgResponseMin =
    taken.length > 0
      ? Math.round(
          taken.reduce((sum, s) => sum + (s.prisEnChargeAt!.getTime() - s.createdAt.getTime()) / 60000, 0) / taken.length
        )
      : null;

  // Ventilation SOS par type
  const sosParType: Record<string, number> = {};
  for (const s of sosAlertes) {
    sosParType[s.type] = (sosParType[s.type] ?? 0) + 1;
  }

  return jsonOk({
    month,
    rapport: {
      entrees: entries,
      sorties: exits,
      ouverturesPortailDistance: portailEvents,
      vehiculesReconnus,
      vehiculesInconnus,
      incidents: secEvenements.filter((e) => e.type === "INCIDENT").length,
      alertes: incidents,
      alertesTraitees: incidentsTraites,
      sosTotal: sosAlertes.length,
      sosParType,
      tempsMoyenPriseEnChargeMin: avgResponseMin,
    },
    evenements: secEvenements.slice(0, 50).map((e) => ({
      id: e.id,
      type: e.type,
      plate: e.plate,
      position: e.position,
      detail: e.detail,
      statut: e.statut,
      handledByName: e.handledByName,
      createdAt: e.createdAt.toISOString(),
    })),
    sos: sosAlertes.map((s) => ({
      id: s.id,
      type: s.type,
      position: s.position,
      statut: s.statut,
      prisEnChargePar: s.prisEnChargePar,
      prisEnChargeAt: s.prisEnChargeAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
    })),
  });
}

/** PATCH /api/manager/security — marquer une alerte traitée : { id } */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "securite");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string; statut?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id) return jsonError("Identifiant requis.");
  const statut = body.statut === "ALERTE" ? "ALERTE" : "TRAITE";

  const evenement = await db.securiteEvenement.findUnique({ where: { id: body.id } });
  if (!evenement || evenement.residenceId !== user.residenceId) return jsonError("Événement introuvable.", 404);

  await db.securiteEvenement.update({
    where: { id: evenement.id },
    data: { statut, handledBy: user.id, handledByName: user.name, handledAt: new Date() },
  });
  return jsonOk({ ok: true, statut });
}
