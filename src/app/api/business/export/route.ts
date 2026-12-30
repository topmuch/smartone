// ─────────────────────────────────────────────────────────────
// Smart Business — EXPORT DES POINTAGES (Excel / PDF)
// GET ?orgId&du&au&uniteId?&employeId?&format=csv|pdf
// Les mêmes filtres que le journal. CSV = séparateur « ; » + BOM UTF-8 :
// s'ouvre directement dans Excel (double-clic). PDF = rapport paginé avec
// récapitulatif (entrées, sorties, refus, retards) + état de la chaîne
// d'intégrité du journal (preuve d'authenticité).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseDeviceMeta } from "@/core/business";
import { verifyScanChain } from "@/core/scan-journal";
import { buildPdf } from "@/lib/pdf";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXPORT_LIMIT = 2000;

function dateFr(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

function heureFr(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function csvCell(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const du = params.get("du");
  const au = params.get("au");
  const uniteId = params.get("uniteId");
  const employeId = params.get("employeId");
  const format = params.get("format") === "pdf" ? "pdf" : "csv";

  if (!orgId) return jsonError("orgId requis", 400);
  if (!du || !DATE_RE.test(du)) return jsonError("Date de début requise (YYYY-MM-DD)", 400);
  if (!au || !DATE_RE.test(au)) return jsonError("Date de fin requise (YYYY-MM-DD)", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const [org, scans, integrity] = await Promise.all([
    db.organisation.findUnique({ where: { id: orgId }, select: { name: true } }),
    db.scans.findMany({
      where: {
        organisationId: orgId,
        sujetType: "EMPLOYE",
        serverTime: {
          gte: new Date(`${du}T00:00:00.000Z`),
          lt: new Date(new Date(`${au}T00:00:00.000Z`).getTime() + 86_400_000),
        },
        ...(uniteId ? { uniteId } : {}),
        ...(employeId ? { sujetId: employeId } : {}),
      },
      orderBy: { serverTime: "desc" },
      take: EXPORT_LIMIT,
      include: { unite: { select: { name: true } } },
    }),
    verifyScanChain(orgId),
  ]);

  const rows = scans.map((s) => {
    const retard = s.direction === "ENTRY" ? parseDeviceMeta(s.deviceMeta).retardMinutes ?? 0 : 0;
    const distance = parseDeviceMeta(s.deviceMeta).distanceM as number | undefined;
    return {
      id: s.id,
      date: dateFr(s.serverTime.toISOString()),
      heure: heureFr(s.serverTime.toISOString()),
      employe: s.personName,
      boutique: s.unite?.name ?? "—",
      action: s.direction === "ENTRY" ? "Entrée" : "Sortie",
      resultat: s.result === "ACCEPTED" ? "Accepté" : `Refusé (${s.reason ?? "?"})`,
      refuse: s.result === "REFUSED",
      retard: s.result === "ACCEPTED" && s.direction === "ENTRY" && retard > 0 ? String(retard) : "",
      gps: s.gpsLat != null && s.gpsLng != null ? `${s.gpsLat.toFixed(5)}, ${s.gpsLng.toFixed(5)}` : "",
      geoOk: s.geoOk == null ? "" : s.geoOk ? "Oui" : "Non",
      distance: distance != null ? `${distance} m` : "",
      selfie: s.selfieUrl ? "Oui" : "Non",
      methode: s.method === "QR_ROTATIF" ? "Pointeuse patron" : "Téléphone employé (QR boutique)",
    };
  });

  const entrees = rows.filter((r) => r.action === "Entrée" && !r.refuse).length;
  const sorties = rows.filter((r) => r.action === "Sortie" && !r.refuse).length;
  const refus = rows.filter((r) => r.refuse).length;
  const retards = rows.filter((r) => r.retard).length;
  const periode = `du ${dateFr(`${du}T00:00:00.000Z`)} au ${dateFr(`${au}T00:00:00.000Z`)}`;

  if (format === "csv") {
    const header = ["Date", "Heure", "Employé", "Boutique", "Action", "Résultat", "Retard (min)", "GPS", "GPS dans la zone", "Distance", "Selfie", "Méthode"];
    const lines = rows.map((r) =>
      [r.date, r.heure, r.employe, r.boutique, r.action, r.resultat, r.retard, r.gps, r.geoOk, r.distance, r.selfie, r.methode].map(csvCell).join(";")
    );
    const csv = "\uFEFF" + [header.map(csvCell).join(";"), ...lines].join("\r\n");
    const filename = `pointages-${du}_${au}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // PDF — rapport paginé (aucune dépendance, src/lib/pdf.ts).
  const content = [
    { type: "title" as const, text: "Rapport de pointage" },
    { type: "subtitle" as const, text: `${org?.name ?? "Smart Business"} — ${periode}` },
    { type: "kv" as const, label: "Pointages acceptés", value: `${entrees} entrée(s), ${sorties} sortie(s)` },
    { type: "kv" as const, label: "Retards au pointage d'entrée", value: String(retards) },
    { type: "kv" as const, label: "Tentatives refusées (anti-triche)", value: String(refus) },
    {
      type: "kv" as const,
      label: "Authenticité du journal",
      value: integrity.intact ? `Chaîne d'intégrité intacte (${integrity.total} scans scellés)` : "⚠ Chaîne rompue — donnée suspecte",
    },
    { type: "text" as const, text: "Chaque ligne : horodatage serveur, selfie et position GPS enregistrés au moment du scan. Les refus sont conservés comme preuves.", size: 8.5 },
    { type: "space" as const, h: 4 },
    {
      type: "table" as const,
      headers: ["Date", "Heure", "Employé", "Boutique", "Action", "Résultat", "Retard", "GPS"],
      widths: [60, 42, 110, 100, 50, 88, 42, 96],
      rows: rows.map((r) => [r.date, r.heure, r.employe, r.boutique, r.action, r.resultat, r.retard ? `${r.retard} min` : "", r.gps]),
      rowColors: rows.map((r) => (r.refuse ? ([0.94, 0.35, 0.35] as [number, number, number]) : null)),
    },
  ];
  const pdf = buildPdf(content, `SmartOne — Smart Business · généré le ${dateFr(new Date().toISOString())} ${heureFr(new Date().toISOString())} UTC · ${rows.length} ligne(s)`);

  const filename = `rapport-pointages-${du}_${au}.pdf`;
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
