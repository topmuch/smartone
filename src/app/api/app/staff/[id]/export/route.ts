import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { STAFF_TYPE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";
import { buildPdf, type PdfLine } from "@/lib/pdf";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/staff/[id]/export?month=YYYY-MM — historique des heures en PDF (base salaire). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: { horaires: { include: { logement: true }, orderBy: { entree: "desc" } } },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  const residenceId = memberships[0]?.logement.residenceId;
  if (staff.residenceId !== residenceId) return jsonError("Accès refusé.", 403);
  if (!logementIds.includes(staff.ownerLogementId)) return jsonError("Seul le logement propriétaire peut exporter.", 403);

  const monthParam = new URL(request.url).searchParams.get("month");
  const month = /^\d{4}-\d{2}$/.test(monthParam ?? "") ? (monthParam as string) : new Date().toISOString().slice(0, 7);
  const monthHoraires = staff.horaires.filter((h) => h.entree.toISOString().slice(0, 7) === month);

  const rows = monthHoraires.map((h) => {
    const minutes = h.sortie ? Math.round((h.sortie.getTime() - h.entree.getTime()) / 60000) : null;
    const alertes = (JSON.parse(h.alerte || "[]") as string[]).join(", ");
    return [
      h.entree.toISOString().slice(0, 10),
      h.logement.name,
      formatDateTime(h.entree),
      h.sortie ? formatDateTime(h.sortie) : "en cours",
      minutes != null ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}` : "-",
      alertes || "-",
    ];
  });
  const totalMinutes = monthHoraires.reduce((acc, h) => {
    return acc + (h.sortie ? Math.max(0, h.sortie.getTime() - h.entree.getTime()) / 60000 : 0);
  }, 0);

  const content: PdfLine[] = [
    { type: "title", text: "SmartOne — Historique du personnel" },
    { type: "subtitle", text: `${staff.name} — ${STAFF_TYPE_LABELS[staff.type] ?? staff.type} — Mois ${month}` },
    { type: "rule" },
    {
      type: "table",
      headers: ["Date", "Logement", "Entrée", "Sortie", "Durée", "Alertes"],
      widths: [55, 70, 90, 90, 50, 80],
      rows: rows.length ? rows : [["-", "-", "-", "-", "-", "Aucun service ce mois"]],
    },
    { type: "space", h: 8 },
    { type: "text", text: `Total du mois : ${Math.floor(totalMinutes / 60)}h${String(Math.round(totalMinutes % 60)).padStart(2, "0")}`, bold: true },
    { type: "space", h: 6 },
    { type: "text", text: "Document généré automatiquement par SmartOne — base des heures à rémunérer." },
  ];

  const pdf = buildPdf(content, `SmartOne — ${staff.name} — ${month}`);
  const filename = `smartone-heures-${staff.name.replace(/\s+/g, "-").toLowerCase()}-${month}.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
