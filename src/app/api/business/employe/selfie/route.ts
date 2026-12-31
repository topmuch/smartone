// ─────────────────────────────────────────────────────────────
// Smart Business — PWA employé : selfie d'enrôlement (photo de référence)
// POST ?orgId { selfie: dataURL } → Employe.selfieRefUrl
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { requireMembre } from "@/core/org";

const MAX_SELFIE_CHARS = 700_000; // ~500 Ko en base64

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "pointage");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["EMPLOYE"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const selfie = typeof body?.selfie === "string" ? body.selfie : "";
  if (!selfie.startsWith("data:image/")) {
    return jsonError("Selfie manquant ou format invalide (image attendue)", 400);
  }
  if (selfie.length > MAX_SELFIE_CHARS) {
    return jsonError("Photo trop lourde — reprenez-la (compression automatique à la capture)", 413);
  }

  const employe = await db.employe.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
    select: { id: true },
  });
  if (!employe) return jsonError("Profil employé introuvable pour cette organisation", 404);

  await db.employe.update({ where: { id: employe.id }, data: { selfieRefUrl: selfie } });
  return jsonOk({ ok: true, selfieRefUrl: selfie });
}
