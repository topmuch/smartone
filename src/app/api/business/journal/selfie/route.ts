// ─────────────────────────────────────────────────────────────
// Smart Business — SELFIE D'UN POINTAGE (consultation patron)
// GET ?orgId&scanId — renvoie la dataURL du selfie enregistré au moment
// du pointage. À la demande (lazy) : les dataURL (~300 Ko) ne transitent
// jamais dans la liste du journal, uniquement photo par photo.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const scanId = params.get("scanId");
  if (!orgId || !scanId) return jsonError("orgId et scanId requis", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const scan = await db.scans.findFirst({
    where: { id: scanId, organisationId: orgId, sujetType: "EMPLOYE" },
    select: { selfieUrl: true },
  });
  if (!scan?.selfieUrl) return jsonError("Aucun selfie pour ce pointage", 404);

  return jsonOk({ selfieUrl: scan.selfieUrl });
}
