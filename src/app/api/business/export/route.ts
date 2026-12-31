// ─────────────────────────────────────────────────────────────
// Smart Business — EXPORT DES POINTAGES (Excel / PDF)
// GET ?orgId&du&au&uniteId?&employeId?&format=csv|pdf
// Les mêmes filtres que le journal. Une ligne = une journée d'un employé :
// date, heure entrée, heure sortie, durée travaillée, retard en format XhXX,
// statut selfie et statut GPS. Les refus anti-triche restent journalisés
// (preuve). CSV = séparateur « ; » + BOM UTF-8 : s'ouvre directement dans
// Excel. PDF = rapport paginé + état de la chaîne d'intégrité.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseDeviceMeta } from "@/core/business";
import { haversineMeters, parseBoutiqueDetails } from "@/core/geofence";
import { verifyScanChain } from "@/core/scan-journal";
import { formatDuree, formatDistance, formatNomPropre } from "@/lib/utils";
import { buildPdf } from "@/lib/pdf";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EXPORT_LIMIT = 2000;

function dateFr(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
}

function heureFr(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}h${String(d.getUTCMinutes()).padStart(2, "0")}`;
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

  const [org, scans, boutiques, integrity] = await Promise.all([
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
      orderBy: { serverTime: "asc" },
      take: EXPORT_LIMIT,
      include: { unite: { select: { name: true } } },
    }),
    // Coordonnées GPS des boutiques : distance de chaque scan pour le statut GPS.
    db.unite.findMany({ where: { organisationId: orgId, type: "BOUTIQUE" }, select: { id: true, details: true } }),
    verifyScanChain(orgId),
  ]);

  const coordsParBoutique = new Map(
    boutiques.map((b) => {
      const d = parseBoutiqueDetails(b.details);
      return [b.id, d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null] as const;
    })
  );

  /** Statut selfie lisible d'un scan. */
  const selfieStatut = (s: typeof scans[number]): string =>
    s.selfieUrl ? "Validé" : s.result === "REFUSED" ? "Refusé" : "";

  /** Statut GPS lisible d'un scan : « Validé - 12 m » / « Refusé - 2,3 km ». */
  function gpsStatut(s: typeof scans[number]): string {
    const meta = parseDeviceMeta(s.deviceMeta);
    const coords = coordsParBoutique.get(s.uniteId ?? "");
    const distanceM =
      s.gpsLat != null && s.gpsLng != null && coords
        ? Math.round(haversineMeters(s.gpsLat, s.gpsLng, coords.lat, coords.lng))
        : (meta.distanceM ?? null);
    if (s.gpsLat != null && s.geoOk === true) return `Validé - ${formatDistance(distanceM)}`;
    if (s.gpsLat != null && s.geoOk === false) return `Refusé - ${formatDistance(distanceM ?? 0)}`;
    if (s.gpsLat == null && s.result === "REFUSED") return "Refusé";
    return "";
  }

  // ── Sessions : une ligne par employé / boutique / journée ──
  const entrees = scans.filter((s) => s.result === "ACCEPTED" && s.direction === "ENTRY");
  const sorties = scans.filter((s) => s.result === "ACCEPTED" && s.direction === "EXIT");
  const refus = scans.filter((s) => s.result === "REFUSED");

  type SessionRow = {
    date: string;
    employe: string;
    boutique: string;
    entree: string;
    sortie: string;
    duree: string;
    retard: string;
    selfie: string;
    gps: string;
    statut: string;
    refuse: boolean;
  };

  const rows: SessionRow[] = [];
  for (const entry of entrees) {
    const jour = entry.serverTime.toISOString().slice(0, 10);
    const sortie = sorties
      .filter((s) => s.sujetId === entry.sujetId && s.uniteId === entry.uniteId && s.serverTime.toISOString().slice(0, 10) === jour)
      .sort((a, b) => b.serverTime.getTime() - a.serverTime.getTime())[0];
    const meta = parseDeviceMeta(entry.deviceMeta);
    const retardMin = meta.retardMinutes ?? 0;
    rows.push({
      date: dateFr(entry.serverTime.toISOString()),
      employe: formatNomPropre(entry.personName),
      boutique: entry.unite?.name ?? "—",
      entree: heureFr(entry.serverTime.toISOString()),
      sortie: sortie ? heureFr(sortie.serverTime.toISOString()) : "",
      duree: sortie ? formatDuree(Math.round((sortie.serverTime.getTime() - entry.serverTime.getTime()) / 60_000)) : "",
      retard: meta.horsHoraire ? "Hors horaire" : retardMin > 0 ? formatDuree(retardMin) : "",
      selfie: selfieStatut(entry),
      gps: gpsStatut(entry),
      statut: sortie ? "Journée complète" : "Sortie manquante",
      refuse: false,
    });
  }
  // Refus anti-triche : conservés comme preuves (toute tentative est tracée).
  for (const r of refus) {
    rows.push({
      date: dateFr(r.serverTime.toISOString()),
      employe: formatNomPropre(r.personName),
      boutique: r.unite?.name ?? "—",
      entree: "",
      sortie: "",
      duree: "",
      retard: "",
      selfie: selfieStatut(r),
      gps: gpsStatut(r),
      statut: `Refusé (${r.reason ?? "?"})`,
      refuse: true,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.employe.localeCompare(b.employe, "fr"));

  const nbEntrees = entrees.length;
  const nbSorties = sorties.length;
  const nbRetards = rows.filter((r) => r.retard && !r.refuse && r.retard !== "Hors horaire").length;

  const periode = `du ${dateFr(`${du}T00:00:00.000Z`)} au ${dateFr(`${au}T00:00:00.000Z`)}`;

  if (format === "csv") {
    const header = ["Date", "Employé", "Boutique", "Entrée", "Sortie", "Durée", "Retard", "Selfie", "GPS", "Statut"];
    const lines = rows.map((r) =>
      [r.date, r.employe, r.boutique, r.entree, r.sortie, r.duree, r.retard, r.selfie, r.gps, r.statut].map(csvCell).join(";")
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
    { type: "kv" as const, label: "Pointages acceptés", value: `${nbEntrees} entrée(s), ${nbSorties} sortie(s)` },
    { type: "kv" as const, label: "Retards au pointage d'entrée", value: String(nbRetards) },
    { type: "kv" as const, label: "Tentatives refusées (anti-triche)", value: String(refus.length) },
    {
      type: "kv" as const,
      label: "Authenticité du journal",
      value: integrity.intact ? `Chaîne d'intégrité intacte (${integrity.total} scans scellés)` : "Chaîne rompue — donnée suspecte",
    },
    { type: "text" as const, text: "Chaque ligne : horodatage serveur, selfie et position GPS enregistrés au moment du scan. Les refus sont conservés comme preuves.", size: 8.5 },
    { type: "space" as const, h: 4 },
    {
      type: "table" as const,
      headers: ["Date", "Employé", "Boutique", "Entrée", "Sortie", "Durée", "Retard", "Selfie", "GPS", "Statut"],
      widths: [55, 88, 84, 40, 40, 42, 55, 42, 62, 70],
      rows: rows.map((r) => [r.date, r.employe, r.boutique, r.entree, r.sortie, r.duree, r.retard, r.selfie, r.gps, r.statut]),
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
