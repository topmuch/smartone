// ─────────────────────────────────────────────────────────────
// Smart Business — Journal de scans unifié (preuves anti-triche)
// GET ?orgId&uniteId?&employeId?&du=YYYY-MM-DD&au=YYYY-MM-DD
// Entrées ET refus (reason exacte : HORS_ZONE, SELFIE_REQUIS, QR_EXPIRE…).
// Chaque sortie est enrichie : durée travaillée du jour + heures sup ;
// chaque scan : statut GPS avec distance vs boutique.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseDeviceMeta } from "@/core/business";
import { haversineMeters, parseBoutiqueDetails } from "@/core/geofence";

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

  const [scans, boutiques, affectations] = await Promise.all([
    db.scans.findMany({ where, orderBy: { serverTime: "desc" }, take: limit, include: { unite: { select: { name: true } } } }),
    // Coordonnées GPS des boutiques : distance du scan calculée côté serveur.
    db.unite.findMany({ where: { organisationId: orgId, type: "BOUTIQUE" }, select: { id: true, details: true } }),
    db.affectationEmploye.findMany({
      where: { employe: { organisationId: orgId } },
      select: { employeId: true, uniteId: true, endHour: true },
    }),
  ]);

  const coordsParBoutique = new Map(
    boutiques.map((b) => {
      const d = parseBoutiqueDetails(b.details);
      return [b.id, d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null] as const;
    })
  );
  const endHourParCouple = new Map(affectations.map((a) => [`${a.employeId}|${a.uniteId}`, a.endHour]));

  // Durée travaillée + heures sup des sorties : première ENTRÉE du jour → sortie.
  const entreesParEmployeJour = new Map<string, Date>();
  for (const s of [...scans].sort((a, b) => a.serverTime.getTime() - b.serverTime.getTime())) {
    if (s.result !== "ACCEPTED" || !["ENTRY", "EXIT"].includes(s.direction)) continue;
    const key = `${s.sujetId}|${s.serverTime.toISOString().slice(0, 10)}`;
    if (s.direction === "ENTRY" && !entreesParEmployeJour.has(key)) {
      entreesParEmployeJour.set(key, s.serverTime);
    }
  }

  return jsonOk({
    scans: scans.map((s) => {
      const meta = parseDeviceMeta(s.deviceMeta);
      const coords = coordsParBoutique.get(s.uniteId ?? "");
      const distanceM =
        s.gpsLat != null && s.gpsLng != null && coords
          ? Math.round(haversineMeters(s.gpsLat, s.gpsLng, coords.lat, coords.lng))
          : (meta.distanceM ?? null);
      let dureeMinutes: number | null = null;
      let supMinutes: number | null = null;
      if (s.direction === "EXIT" && s.result === "ACCEPTED") {
        const entree = entreesParEmployeJour.get(`${s.sujetId}|${s.serverTime.toISOString().slice(0, 10)}`);
        if (entree) dureeMinutes = Math.round((s.serverTime.getTime() - entree.getTime()) / 60_000);
        const endHour = endHourParCouple.get(`${s.sujetId}|${s.uniteId ?? ""}`);
        if (endHour) {
          supMinutes = Math.max(0, (s.serverTime.getUTCHours() * 60 + s.serverTime.getUTCMinutes()) - endHour * 60);
        }
      }
      return {
        id: s.id,
        serverTime: s.serverTime.toISOString(),
        direction: s.direction,
        result: s.result,
        reason: s.reason,
        method: s.method,
        personName: s.personName,
        employeId: s.sujetId,
        uniteName: s.unite?.name ?? null,
        uniteLat: coords?.lat ?? null,
        uniteLng: coords?.lng ?? null,
        geoOk: s.geoOk,
        // Position GPS enregistrée au moment du scan (contrôle patron :
        // où était réellement l'employé, et où était le fraudeur en cas de refus HORS_ZONE).
        gpsLat: s.gpsLat,
        gpsLng: s.gpsLng,
        distanceM,
        retardMinutes: s.direction === "ENTRY" ? meta.retardMinutes ?? 0 : null,
        horsHoraire: s.direction === "ENTRY" ? Boolean(meta.horsHoraire) : false,
        dureeMinutes,
        supMinutes,
        hasSelfie: Boolean(s.selfieUrl),
        scannerName: s.scannerName,
      };
    }),
  });
}
