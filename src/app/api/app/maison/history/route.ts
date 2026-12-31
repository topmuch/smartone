import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { MAISON_SOURCE_LABELS } from "@/lib/constants";
import { requireResidentModule } from "@/core/modules";

/**
 * GET /api/app/maison/history — historique d'accès maison unifié :
 * "Qui a ouvert, quand, avec quel QR" — fusion des scans guérite (portes/QR)
 * et des événements appareils (ouverture à distance, mode absent…).
 */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "maison");
  if (moduleError) return moduleError;

  const url = new URL(request.url);
  const logementIdParam = url.searchParams.get("logementId");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const membership =
    (logementIdParam && memberships.find((m) => m.logementId === logementIdParam)) ||
    memberships.find((m) => m.isPrimary) ||
    memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);
  const logementId = membership.logementId;

  const [scans, events] = await Promise.all([
    db.scan.findMany({
      where: { logementId, result: "AUTHORIZED" },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { invitation: { select: { type: true, qrCode: true } } },
    }),
    db.maisonEvenement.findMany({
      where: { logementId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  type HistoryLine = { date: string; who: string; what: string; how: string; kind: string };
  const lines: HistoryLine[] = [];

  for (const s of scans) {
    const how =
      s.personType === "MEMBER"
        ? "QR personnel"
        : s.personType === "DELIVERY"
          ? "QR livreur 15 min"
          : s.personType === "ARTISAN"
            ? "QR artisan"
            : s.personType === "GUEST"
              ? "QR invité"
              : s.personType;
    lines.push({
      date: s.createdAt.toISOString(),
      who: s.personName,
      what: s.direction === "ENTRY" ? "Entrée à la guérite" : "Sortie",
      how,
      kind: "SCAN",
    });
  }

  for (const e of events) {
    lines.push({
      date: e.createdAt.toISOString(),
      who: e.userName ?? "—",
      what: e.detail || e.action.replaceAll("_", " ").toLowerCase(),
      how: MAISON_SOURCE_LABELS[e.source] ?? e.source,
      kind: "DEVICE",
    });
  }

  lines.sort((a, b) => (a.date < b.date ? 1 : -1));

  return jsonOk({
    logementName: membership.logement.name,
    history: lines.slice(0, 60).map((l, i) => ({ id: `${l.kind}-${i}`, ...l })),
  });
}
