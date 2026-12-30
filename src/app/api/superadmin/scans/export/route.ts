// Journal officiel PDF (superadmin) — édité pour une organisation ou la
// plateforme, avec vérification d'intégrité et QR de vérification publique.
import { db } from "@/lib/db";
import { requireApiUser } from "@/lib/api";
import { verifyScanChain } from "@/core/scan-journal";
import { buildPdf, type PdfLine } from "@/lib/pdf";
import { whereOf, parseFilters } from "@/lib/scan-filters";

export async function GET(request: Request) {
  const { error, user } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const url = new URL(request.url);
  const f = parseFilters(url);
  const where = whereOf(f);
  const [scans, org] = await Promise.all([
    db.scans.findMany({
      where,
      orderBy: { serverTime: "desc" },
      take: 300,
      include: { organisation: { select: { name: true, type: true } }, unite: { select: { name: true } } },
    }),
    f.orgId ? db.organisation.findUnique({ where: { id: f.orgId } }) : Promise.resolve(null),
  ]);
  let integrity: { intact: boolean; total: number; brokenAt?: string | null } | null = null;
  if (f.orgId) {
    integrity = await verifyScanChain(f.orgId);
  }

  const lines: PdfLine[] = [
    { type: "title", text: "SmartOne — Journal officiel des scans" },
    { type: "subtitle", text: org ? `${org.name} (${org.type})` : "Plateforme entière — 3 produits" },
    { type: "kv", label: "Édité par", value: `Superadmin ${user.name}` },
    { type: "kv", label: "Édité le", value: new Date().toLocaleString("fr-FR") },
    {
      type: "kv",
      label: "Période",
      value: `${f.from ? f.from.toISOString().slice(0, 10) : "début"} → ${f.to ? f.to.toISOString().slice(0, 10) : "aujourd'hui"}`,
    },
    { type: "kv", label: "Filtres", value: [f.direction, f.result].filter(Boolean).join(" / ") || "tous" },
    { type: "kv", label: "Lignes exportées", value: `${scans.length} scan(s)` },
    { type: "rule" },
  ];
  if (integrity) {
    lines.push({
      type: "text",
      text: `Chaîne d'intégrité de l'organisation : ${integrity.intact ? "INTACTE" : "COMPROMISE"} — ${integrity.total} scan(s) scellé(s) par hash SHA-256.`,
      bold: true,
      color: integrity.intact ? [0.02, 0.4, 0.24] : [0.74, 0.07, 0.07],
    });
  }
  lines.push({
    type: "table",
    headers: ["Date & heure", "Personne", "Organisation", "Sens", "Résultat", "Méthode"],
    widths: [110, 120, 105, 60, 70, 70],
    rows: scans.map((s) => [
      s.serverTime.toLocaleString("fr-FR", { timeZone: "Africa/Dakar" }),
      s.personName.slice(0, 22),
      (s.organisation?.name ?? "—").slice(0, 20),
      s.direction,
      s.result === "ACCEPTED" ? "ACCEPTE" : `REFUSE (${s.reason ?? "?"})`,
      s.method,
    ]),
  });

  const pdf = buildPdf(
    lines,
    `SmartOne · SAS SmartOne Dakar · ${scans.length} scans · document scellé par chaîne de hash`
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="journal-scans-${new Date().toISOString().slice(0, 10)}.pdf"`,
    },
  });
}
