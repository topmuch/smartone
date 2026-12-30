// ─────────────────────────────────────────────────────────────
// Smart Business — RÉSOLUTION DU QR MURAL BOUTIQUE
// GET ?u=<uniteId> ou ?code=BQE-XXXX
// L'employé vient de scanner le QR imprimé près du comptoir : on identifie
// la boutique et vérifie qu'il y est affecté, quel que soit son nombre
// d'organisations (le QR ne contient PAS l'orgId, seulement la boutique).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseBoutiqueDetails } from "@/core/geofence";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const params = new URL(request.url).searchParams;
  const uniteId = params.get("u");
  const code = params.get("code");
  if (!uniteId && !code) return jsonError("QR de boutique invalide", 400);

  const unite = await db.unite.findFirst({
    where: {
      ...(uniteId ? { id: uniteId } : { code: code ?? "" }),
      type: "BOUTIQUE",
    },
  });
  if (!unite) return jsonError("Boutique introuvable — ce QR n'est plus valide", 404);
  if (!unite.active) return jsonError("Cette boutique est désactivée", 403);

  const { error: err } = await requireMembre(unite.organisationId, user.id, ["EMPLOYE"], user.role);
  if (err) {
    return jsonError("Vous n'êtes pas employé de cette boutique — connectez-vous avec le compte donné par votre patron", 403);
  }

  const employe = await db.employe.findUnique({
    where: { organisationId_userId: { organisationId: unite.organisationId, userId: user.id } },
    select: { id: true, active: true },
  });
  if (!employe || !employe.active) {
    return jsonError("Votre profil employé n'est pas actif — contactez votre patron", 403);
  }

  const affectation = await db.affectationEmploye.findUnique({
    where: { employeId_uniteId: { employeId: employe.id, uniteId: unite.id } },
    select: { id: true },
  });

  const details = parseBoutiqueDetails(unite.details);

  return jsonOk({
    orgId: unite.organisationId,
    uniteId: unite.id,
    uniteName: unite.name,
    code: unite.code,
    affected: Boolean(affectation),
    hasGps: details.lat != null && details.lng != null,
    rayonM: details.rayonM,
  });
}
