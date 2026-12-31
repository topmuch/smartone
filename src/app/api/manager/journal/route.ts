// ─────────────────────────────────────────────────────────────
// MAIN COURANTE NUMÉRIQUE (journal d'audit) — Syndic SmartOne.
// GET /api/manager/journal : chaque passage enregistre automatiquement
//   l'heure, l'identité du visiteur, le logement hôte (résident) et le
//   gardien ayant validé l'entrée — consultable et filtrable par le syndic.
// Filtres : date (AAAA-MM-JJ), direction, result, logementId, gardien, q (nom).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

async function residenceIdOf(userId: string): Promise<string | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { residenceId: true } });
  return user?.residenceId ?? null;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = await residenceIdOf(user.id);
  if (!residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const params = new URL(request.url).searchParams;
  const date = params.get("date"); // AAAA-MM-JJ
  const direction = params.get("direction"); // ENTRY | EXIT
  const result = params.get("result"); // AUTHORIZED | DENIED | EXPIRED
  const logementId = params.get("logementId");
  const gardien = params.get("gardien");
  const q = (params.get("q") ?? "").trim();
  const limitRaw = Number.parseInt(params.get("limit") ?? "200", 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 500) : 200;

  const logements = await db.logement.findMany({
    where: { residenceId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const logementIds = logements.map((l) => l.id);

  // Plage du jour en heure locale du serveur (défaut : aujourd'hui).
  let start: Date | undefined;
  let end: Date | undefined;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    start = new Date(`${date}T00:00:00`);
    end = new Date(`${date}T23:59:59.999`);
  }

  const scans = await db.scan.findMany({
    where: {
      logementId: { in: logementIds },
      ...(logementId ? { logementId } : {}),
      ...(direction === "ENTRY" || direction === "EXIT" ? { direction } : {}),
      ...(result === "AUTHORIZED" || result === "DENIED" || result === "EXPIRED" ? { result } : {}),
      ...(gardien ? { scannedByName: gardien } : {}),
      ...(q ? { personName: { contains: q } } : {}),
      ...(start && end ? { createdAt: { gte: start, lte: end } } : {}),
    },
    include: { logement: { select: { name: true, ownerName: true } } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return jsonOk({
    logements,
    gardiens: [...new Set(scans.map((s) => s.scannedByName).filter(Boolean))],
    entries: scans.map((s) => ({
      id: s.id,
      heure: s.createdAt.toISOString(),
      personName: s.personName,
      personType: s.personType,
      direction: s.direction,
      result: s.result,
      logementName: s.logement.name,
      hostName: s.logement.ownerName,
      scannedByName: s.scannedByName,
    })),
    stats: {
      total: scans.length,
      entrees: scans.filter((s) => s.direction === "ENTRY").length,
      sorties: scans.filter((s) => s.direction === "EXIT").length,
      refus: scans.filter((s) => s.result !== "AUTHORIZED").length,
    },
  });
}
