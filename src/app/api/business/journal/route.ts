// ─────────────────────────────────────────────────────────────
// Smart Business — Journal de scans unifié (preuves anti-triche)
// GET ?orgId&uniteId?&employeId?&du=YYYY-MM-DD&au=YYYY-MM-DD
// Entrées ET refus (reason exacte : HORS_ZONE, SELFIE_REQUIS, QR_EXPIRE…).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseDeviceMeta } from "@/core/business";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const uniteId = params.get("uniteId");
  const employeId = params.get("employeId");
  const du = params.get("du");
  const au = params.get("au");
  const limitRaw = params.get("limit");
  const limit =
    limitRaw && Number.isFinite(Number(limitRaw))
      ? Math.min(300, Math.max(1, Math.round(Number(limitRaw))))
      : 100;

  if ((du && !DATE_RE.test(du)) || (au && !DATE_RE.test(au))) {
    return jsonError("Format de date invalide (YYYY-MM-DD attendu)", 400);
  }

  const where = {
    organisationId: orgId,
    sujetType: "EMPLOYE",
    ...(uniteId ? { uniteId } : {}),
    ...(employeId ? { sujetId: employeId } : {}),
    ...(du || au
      ? {
          serverTime: {
            ...(du ? { gte: new Date(`${du}T00:00:00.000Z`) } : {}),
            ...(au ? { lt: new Date(new Date(`${au}T00:00:00.000Z`).getTime() + 86_400_000) } : {}),
          },
        }
      : {}),
  };

  const scans = await db.scans.findMany({
    where,
    orderBy: { serverTime: "desc" },
    take: limit,
    include: { unite: { select: { name: true } } },
  });

  return jsonOk({
    scans: scans.map((s) => ({
      id: s.id,
      serverTime: s.serverTime.toISOString(),
      direction: s.direction,
      result: s.result,
      reason: s.reason,
      method: s.method,
      personName: s.personName,
      employeId: s.sujetId,
      uniteName: s.unite?.name ?? null,
      geoOk: s.geoOk,
      // Position GPS enregistrée au moment du scan (contrôle patron :
      // où était réellement l'employé, et où était le fraudeur en cas de refus HORS_ZONE).
      gpsLat: s.gpsLat,
      gpsLng: s.gpsLng,
      retardMinutes: s.direction === "ENTRY" ? (parseDeviceMeta(s.deviceMeta).retardMinutes ?? 0) : null,
      hasSelfie: Boolean(s.selfieUrl),
      scannerName: s.scannerName,
    })),
  });
}
