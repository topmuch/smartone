import { requireApiUser, jsonError, jsonOk } from "@/lib/api";
import { db } from "@/lib/db";
import type { GuardScanDto } from "@/app/guard/types";

function startOfToday() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return start;
}

/**
 * GET /api/guard/history — scans de la résidence.
 * Params : limit (défaut 60, max 200), direction (ENTRY|EXIT), today=1.
 */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte gardien", 403);

  const params = new URL(request.url).searchParams;

  const limitRaw = Number.parseInt(params.get("limit") ?? "60", 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 200) : 60;

  const directionParam = params.get("direction");
  const direction = directionParam === "ENTRY" || directionParam === "EXIT" ? directionParam : null;
  const todayOnly = params.get("today") === "1";

  const logements = await db.logement.findMany({
    where: { residenceId: user.residenceId },
    select: { id: true },
  });
  if (logements.length === 0) return jsonOk({ scans: [] as GuardScanDto[] });

  const scans = await db.scan.findMany({
    where: {
      logementId: { in: logements.map((logement) => logement.id) },
      ...(direction ? { direction } : {}),
      ...(todayOnly ? { createdAt: { gte: startOfToday() } } : {}),
    },
    include: { logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  const dtos: GuardScanDto[] = scans.map((scan) => ({
    id: scan.id,
    personName: scan.personName,
    personType: scan.personType,
    direction: scan.direction,
    result: scan.result,
    logementName: scan.logement.name,
    scannedByName: scan.scannedByName,
    createdAt: scan.createdAt.toISOString(),
  }));

  return jsonOk({ scans: dtos });
}
