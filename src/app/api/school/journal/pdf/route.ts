// ─────────────────────────────────────────────────────────────
// SCHOOL — Journal PDF d'un élève (DIRECTEUR uniquement).
// GET ?orgId&eleveId&du(YYYY-MM-DD)?&au?
// Colonnes : Date / Entrée / Sortie / Récupéré par / Scanné par.
// Mention : « Journal horodaté serveur, chaîne d'intégrité vérifiée ».
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { verifyScanChain } from "@/core/scan-journal";
import { buildPdf, type PdfLine } from "@/lib/pdf";
import { dakarDateStr, dayBounds, formatHHhMM } from "@/core/school";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const eleveId = params.get("eleveId");
  if (!orgId || !eleveId) return jsonError("orgId et eleveId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    include: {
      classe: { select: { name: true } },
      annee: { select: { label: true } },
      organisation: { select: { name: true } },
    },
  });
  if (!eleve || eleve.organisationId !== orgId) return jsonError("Élève introuvable", 404);

  const today = dakarDateStr();
  const du = params.get("du") ?? today.slice(0, 8) + "01";
  const au = params.get("au") ?? today;
  const { start, end } = { start: dayBounds(du).start, end: dayBounds(au).end };

  const rows = await db.scans.findMany({
    where: {
      organisationId: orgId,
      sujetType: "ELEVE",
      sujetId: eleveId,
      direction: { in: ["ENTRY", "EXIT"] },
      result: "ACCEPTED",
      serverTime: { gte: start, lt: end },
    },
    orderBy: { serverTime: "asc" },
  });

  const integrity = await verifyScanChain(orgId);

  // Regroupement par jour : première entrée, dernière sortie, récupéré par.
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const day = r.serverTime.toISOString().slice(0, 10);
    const list = byDay.get(day) ?? [];
    list.push(r);
    byDay.set(day, list);
  }

  const tableRows: string[][] = [];
  for (const [day, list] of byDay) {
    const entries = list.filter((r) => r.direction === "ENTRY");
    const exits = list.filter((r) => r.direction === "EXIT");
    const entree = entries[0];
    const sortie = exits[exits.length - 1];
    let recuperePar = "-";
    let scannePar = "—";
    if (sortie) {
      try {
        const meta = JSON.parse(sortie.deviceMeta || "{}") as { tuteurName?: string };
        if (meta.tuteurName) recuperePar = meta.tuteurName;
      } catch {
        recuperePar = "-";
      }
    }
    const scanners = [...new Set([...entries, ...exits].map((r) => r.scannerName).filter(Boolean))] as string[];
    if (scanners.length > 0) scannePar = scanners.join(" / ");
    tableRows.push([
      day,
      entree ? formatHHhMM(entree.serverTime) : "—",
      sortie ? formatHHhMM(sortie.serverTime) : "—",
      recuperePar,
      scannePar,
    ]);
  }

  const content: PdfLine[] = [
    { type: "title", text: "Smart School — Journal de présence" },
    { type: "subtitle", text: `${eleve.organisation.name} — ${eleve.firstName} ${eleve.lastName} (${eleve.classe.name})` },
    { type: "rule" },
    { type: "kv", label: "Année scolaire", value: eleve.annee?.label ?? "—" },
    { type: "kv", label: "Code carte", value: eleve.carteCode },
    { type: "kv", label: "Période", value: `${du} au ${au}` },
    { type: "kv", label: "Lignes de scan", value: String(rows.length) },
    {
      type: "text",
      text: integrity.intact
        ? `Journal horodaté serveur, chaîne d'intégrité vérifiée (${integrity.total} lignes scellées).`
        : "Journal horodaté serveur — ATTENTION : chaîne d'intégrité NON vérifiée.",
      bold: !integrity.intact,
    },
    { type: "space", h: 6 },
    { type: "table", headers: ["Date", "Entrée", "Sortie", "Récupéré par", "Scanné par"], widths: [90, 70, 70, 150, 130], rows: tableRows },
    { type: "space", h: 10 },
    { type: "text", text: "Document généré automatiquement par SmartOne — horodatage serveur Dakar, preuve d'intégrité par chaîne de hash SHA-256." },
  ];

  const pdf = buildPdf(
    content,
    `${eleve.organisation.name} — Journal de présence — ${eleve.firstName} ${eleve.lastName}`
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="journal-${eleve.carteCode}-${du}-${au}.pdf"`,
    },
  });
}
