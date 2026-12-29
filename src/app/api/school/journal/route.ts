// ─────────────────────────────────────────────────────────────
// SCHOOL — Journal de scans unifié (DIRECTEUR | ENSEIGNANT).
// GET ?orgId&classeId?&eleveId?&du(YYYY-MM-DD)?&au?&limit?
// Lignes horodatées serveur avec hashes (payloadHash / prevHash) pour la preuve.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { dayBounds } from "@/core/school";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;

  const classeId = params.get("classeId");
  const eleveId = params.get("eleveId");
  const du = params.get("du");
  const au = params.get("au");
  const limitRaw = Number(params.get("limit") ?? 100);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 500) : 100;

  const serverTime: { gte?: Date; lt?: Date } = {};
  if (du && /^\d{4}-\d{2}-\d{2}$/.test(du)) serverTime.gte = dayBounds(du).start;
  if (au && /^\d{4}-\d{2}-\d{2}$/.test(au)) serverTime.lt = dayBounds(au).end;

  const rows = await db.scans.findMany({
    where: {
      organisationId: orgId,
      sujetType: "ELEVE",
      ...(classeId ? { uniteId: classeId } : {}),
      ...(eleveId ? { sujetId: eleveId } : {}),
      ...(Object.keys(serverTime).length ? { serverTime } : {}),
    },
    orderBy: { serverTime: "desc" },
    take: limit,
  });

  const classes = await db.unite.findMany({
    where: { organisationId: orgId, type: "CLASSE" },
    select: { id: true, name: true },
  });
  const classeNameById = new Map(classes.map((c) => [c.id, c.name]));

  return jsonOk({
    lignes: rows.map((r) => {
      let deviceMeta: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(r.deviceMeta || "{}") as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) deviceMeta = parsed as Record<string, unknown>;
      } catch {
        deviceMeta = {};
      }
      return {
        id: r.id,
        serverTime: r.serverTime.toISOString(),
        direction: r.direction,
        sujetId: r.sujetId,
        personName: r.personName,
        result: r.result,
        reason: r.reason,
        scannerName: r.scannerName,
        method: r.method,
        deviceMeta,
        payloadHash: r.payloadHash,
        prevHash: r.prevHash,
        classeName: r.uniteId ? (classeNameById.get(r.uniteId) ?? null) : null,
      };
    }),
  });
}
