// ─────────────────────────────────────────────────────────────
// Smart Business — POINTAGE BYOD (l'employé pointe depuis son téléphone)
// POST ?orgId { uniteId, selfie (dataURL OBLIGATOIRE), gpsLat?, gpsLng? }
// Anti-triche : selfie live obligatoire, GPS vérifié dans le rayon de la
// boutique, direction auto (dernier scan du jour inversé), refus journalisés.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { processPointage } from "@/core/business";
import { requireModule, organisationOrgKey } from "@/core/modules";

const MAX_SELFIE_CHARS = 700_000; // ~500 Ko en base64 (le client compresse à ~320 px / 0.6)

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  // orgId accepté dans le body OU la query (la PWA employé l'envoie en query).
  const orgId =
    typeof body?.orgId === "string" && body.orgId ? body.orgId : new URL(request.url).searchParams.get("orgId") ?? "";
  const uniteId = typeof body?.uniteId === "string" ? body.uniteId : "";
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "pointage");
  if (moduleError) return moduleError;
  if (!uniteId) return jsonError("Sélectionnez la boutique où vous pointer", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["EMPLOYE"], user.role);
  if (err) return err;

  const employe = await db.employe.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
  });
  if (!employe) return jsonError("Profil employé introuvable pour cette organisation", 404);
  if (!employe.active) return jsonError("Votre profil employé est désactivé — contactez le patron", 403);

  const unite = await db.unite.findFirst({
    where: { id: uniteId, organisationId: orgId, type: "BOUTIQUE" },
  });
  if (!unite) return jsonError("Boutique introuvable", 404);
  if (!unite.active) return jsonError("Cette boutique est désactivée", 403);

  // L'employé doit être affecté à cette boutique.
  const affectation = await db.affectationEmploye.findUnique({
    where: { employeId_uniteId: { employeId: employe.id, uniteId: unite.id } },
    select: { id: true },
  });
  if (!affectation) {
    return jsonError("Vous n'êtes pas affecté à cette boutique", 403);
  }

  const selfie = typeof body?.selfie === "string" && body.selfie.startsWith("data:image/") ? body.selfie : null;
  if (selfie && selfie.length > MAX_SELFIE_CHARS) {
    return jsonError("Photo trop lourde — reprenez le selfie (la capture est compressée automatiquement)", 413);
  }

  const gpsLat = Number.isFinite(Number(body?.gpsLat)) ? Number(body.gpsLat) : null;
  const gpsLng = Number.isFinite(Number(body?.gpsLng)) ? Number(body.gpsLng) : null;

  const result = await processPointage({
    unite: { id: unite.id, organisationId: unite.organisationId, name: unite.name, details: unite.details },
    employe: { id: employe.id, nom: user.name },
    selfie,
    gpsLat,
    gpsLng,
    method: "QR_UNITE",
    scannerUserId: user.id,
    scannerName: user.name,
  });

  // Un refus anti-triche reste un 200 : { status: "REFUSED", reasonCode, reason }.
  // Annonce vocale du pointage (Smart Business) : le client accueille
  // l'employé par son nom — « Bonjour Madame Niang, bonne journée ! » /
  // « Bonsoir Madame Niang, bonne soirée ! » — la civilité vient du compte.
  if (result.status === "ACCEPTED") {
    const compte = await db.user.findUnique({
      where: { id: user.id },
      select: { civility: true },
    });
    return jsonOk({
      ...result,
      personne: { nom: user.name, civility: compte?.civility ?? null },
    });
  }
  return jsonOk(result);
}
