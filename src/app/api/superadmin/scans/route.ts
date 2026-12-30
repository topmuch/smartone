// ─────────────────────────────────────────────────────────────
// SUPERADMIN — SUPERVISION SÉCURITÉ & SCANS (les 3 produits).
// GET ?orgId&direction&result&from&to&page&q → journal global paginé.
// Sous-routes : /integrity (chaîne de hash), /fraud (détection),
// /export (journal officiel PDF).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { parseFilters, whereOf } from "@/lib/scan-filters";

const PAGE_SIZE = 50;

/** GET — journal global paginé des scans des 3 produits. */
export async function GET(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const url = new URL(request.url);
  const f = parseFilters(url);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);

  const where = whereOf(f);
  const [total, scans, orgs] = await Promise.all([
    db.scans.count({ where }),
    db.scans.findMany({
      where,
      orderBy: { serverTime: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        organisation: { select: { id: true, name: true, type: true } },
        unite: { select: { name: true, type: true } },
      },
    }),
    db.organisation.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, type: true, status: true } }),
  ]);

  return jsonOk({
    total,
    page,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    scans: scans.map((s) => ({
      id: s.id,
      org: s.organisation ? { id: s.organisation.id, name: s.organisation.name, type: s.organisation.type } : null,
      unite: s.unite?.name ?? null,
      direction: s.direction,
      sujetType: s.sujetType,
      personName: s.personName,
      scannerName: s.scannerName,
      method: s.method,
      result: s.result,
      reason: s.reason,
      selfieUrl: s.selfieUrl,
      gps: s.gpsLat !== null && s.gpsLng !== null ? { lat: s.gpsLat, lng: s.gpsLng, ok: s.geoOk } : null,
      serverTime: s.serverTime.toISOString(),
    })),
    orgs,
  });
}
