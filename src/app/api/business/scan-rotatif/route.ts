// ─────────────────────────────────────────────────────────────
// Smart Business — MODE POINTEUSE : le patron / manager / gardien scanne
// le QR rotatif affiché dans l'app de l'employé.
// POST ?orgId { uniteId, code: "EMP-<employeId>-<totp>", selfie?, gpsLat?, gpsLng? }
// Anti-triche : le code change toutes les 30 s (photo envoyée au collègue =
// périmée), GPS vérifié comme en BYOD, tous les refus sont journalisés.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import { parseRotatifQr, verifyRotatifQr } from "@/core/totp";
import { processPointage, type PointageResult } from "@/core/business";
import { requireModule, organisationOrgKey } from "@/core/modules";

const MAX_SELFIE_CHARS = 700_000;

async function refusRotatif(
  orgId: string,
  uniteId: string,
  employeId: string,
  personName: string,
  scannerUserId: string,
  scannerName: string,
  reason: string
) {
  await appendScan({
    organisationId: orgId,
    uniteId,
    direction: "ENTRY",
    sujetType: "EMPLOYE",
    sujetId: employeId,
    personName,
    scannerUserId,
    scannerName,
    method: "QR_ROTATIF",
    result: "REFUSED",
    reason,
  });
  return {
    status: "REFUSED" as const,
    reasonCode: reason,
    reason:
      reason === "QR_EXPIRE"
        ? "QR périmé ou invalide — demandez à l'employé d'afficher son QR du moment."
        : reason === "EMPLOYE_INCONNU"
          ? "Employé introuvable pour cette organisation."
          : reason === "EMPLOYE_INACTIF"
            ? "Le profil de cet employé est désactivé."
            : "Pointage refusé.",
  };
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const uniteId = typeof body?.uniteId === "string" ? body.uniteId : "";
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "pointage");
  if (moduleError) return moduleError;
  if (!uniteId) return jsonError("uniteId (boutique de la pointeuse) requis", 400);
  if (!code) return jsonError("Code QR manquant", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER", "GARDIEN"], user.role);
  if (err) return err;

  const unite = await db.unite.findFirst({
    where: { id: uniteId, organisationId: orgId, type: "BOUTIQUE" },
  });
  if (!unite) return jsonError("Boutique introuvable", 404);
  if (!unite.active) return jsonError("Cette boutique est désactivée", 403);

  const parsed = parseRotatifQr(code);
  if (!parsed) {
    const refusal = await refusRotatif(orgId, unite.id, "INCONNU", "Employé inconnu", user.id, user.name, "QR_EXPIRE");
    return jsonOk(refusal satisfies PointageResult);
  }

  const employe = await db.employe.findFirst({
    where: { id: parsed.employeId, organisationId: orgId },
    include: { user: { select: { name: true } } },
  });
  if (!employe) {
    const refusal = await refusRotatif(orgId, unite.id, parsed.employeId, "Employé inconnu", user.id, user.name, "EMPLOYE_INCONNU");
    return jsonOk(refusal satisfies PointageResult);
  }
  if (!employe.active) {
    const refusal = await refusRotatif(orgId, unite.id, employe.id, employe.user.name, user.id, user.name, "EMPLOYE_INACTIF");
    return jsonOk(refusal satisfies PointageResult);
  }

  if (!verifyRotatifQr(code, employe.totpSecret, employe.id)) {
    const refusal = await refusRotatif(orgId, unite.id, employe.id, employe.user.name, user.id, user.name, "QR_EXPIRE");
    return jsonOk(refusal satisfies PointageResult);
  }

  const selfie = typeof body?.selfie === "string" && body.selfie.startsWith("data:image/") ? body.selfie : null;
  if (selfie && selfie.length > MAX_SELFIE_CHARS) {
    return jsonError("Photo trop lourde", 413);
  }
  const gpsLat = Number.isFinite(Number(body?.gpsLat)) ? Number(body.gpsLat) : null;
  const gpsLng = Number.isFinite(Number(body?.gpsLng)) ? Number(body.gpsLng) : null;

  const result = await processPointage({
    unite: { id: unite.id, organisationId: unite.organisationId, name: unite.name, details: unite.details },
    employe: { id: employe.id, nom: employe.user.name },
    selfie,
    gpsLat,
    gpsLng,
    method: "QR_ROTATIF",
    scannerUserId: user.id,
    scannerName: user.name,
  });

  return jsonOk({ ...result, employe: { name: employe.user.name, poste: employe.poste } });
}
