// Détection de fraude plateforme : refus récents + même QR à 2 endroits (24 h).
import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const now = new Date();
  const day = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  // Refus des dernières 24 h (selfie non conforme, GPS hors zone, QR inconnu…)
  const refused = await db.scans.findMany({
    where: { result: "REFUSED", serverTime: { gte: day } },
    orderBy: { serverTime: "desc" },
    take: 30,
    include: { organisation: { select: { name: true, type: true } } },
  });

  // Même QR (unité) scanné à 2 endroits éloignés (> 1 km) en 24 h : QR copié.
  const recent = await db.scans.findMany({
    where: { uniteId: { not: null }, gpsLat: { not: null }, gpsLng: { not: null }, serverTime: { gte: day } },
    include: { unite: { select: { name: true } }, organisation: { select: { name: true } } },
    orderBy: { serverTime: "desc" },
    take: 500,
  });
  const byUnite = new Map<string, typeof recent>();
  for (const s of recent) {
    if (!s.uniteId) continue;
    const list = byUnite.get(s.uniteId) ?? [];
    list.push(s);
    byUnite.set(s.uniteId, list);
  }
  const multiLocation: {
    uniteName: string | null;
    orgName: string | null;
    ecartKm: number;
    scans: number;
  }[] = [];
  for (const [, list] of byUnite) {
    if (list.length < 2) continue;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        if (a.gpsLat === null || a.gpsLng === null || b.gpsLat === null || b.gpsLng === null) continue;
        const d = distanceKm(a.gpsLat, a.gpsLng, b.gpsLat, b.gpsLng);
        if (d > 1) {
          multiLocation.push({
            uniteName: a.unite?.name ?? null,
            orgName: a.organisation?.name ?? null,
            ecartKm: Math.round(d * 10) / 10,
            scans: list.length,
          });
          break outer;
        }
      }
    }
  }

  return jsonOk({
    refused: refused.map((s) => ({
      id: s.id,
      personName: s.personName,
      org: s.organisation?.name ?? null,
      reason: s.reason,
      gps: s.gpsLat !== null ? { lat: s.gpsLat, lng: s.gpsLng } : null,
      serverTime: s.serverTime.toISOString(),
    })),
    multiLocation: multiLocation.slice(0, 20),
  });
}
