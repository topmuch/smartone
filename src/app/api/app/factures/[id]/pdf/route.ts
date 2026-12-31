import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { buildPdf, formatFcfa, type PdfLine } from "@/lib/pdf";
import { formatDateTime } from "@/lib/utils";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/factures/[id]/pdf — facture détaillée en PDF (avec reçu si payée). Résident ou syndic. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT", "MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "factures");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const facture = await db.facture.findUnique({
    where: { id },
    include: {
      logement: { include: { residence: true } },
      payments: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!facture) return jsonError("Facture introuvable.", 404);
  const allowed =
    (user.role === "RESIDENT" && logementIds.includes(facture.logementId)) ||
    (user.role === "MANAGER" && user.residenceId === facture.residenceId);
  if (!allowed) return jsonError("Facture introuvable.", 404);

  const payment = [...facture.payments].reverse().find((p) => p.status === "PAID");
  const paid = facture.statut === "PAID";

  const content: PdfLine[] = [
    { type: "title", text: paid ? "SmartOne — Facture & reçu" : "SmartOne — Facture" },
    { type: "subtitle", text: `${facture.logement.residence.name} — ${facture.logement.name} — Mois ${facture.mois}` },
    { type: "rule" },
    { type: "kv", label: "Type de facture", value: FACTURE_TYPE_LABELS[facture.type] ?? facture.type },
    { type: "kv", label: "Période", value: facture.mois },
    ...(facture.detail ? [{ type: "kv" as const, label: "Détail / compteurs", value: facture.detail }] : []),
    ...(facture.label ? [{ type: "kv" as const, label: "Libellé", value: facture.label }] : []),
    { type: "kv", label: "Montant dû", value: formatFcfa(facture.montant) },
    { type: "kv", label: "Échéance", value: facture.dateEcheance.toISOString().slice(0, 10) },
    { type: "rule" },
    ...(paid && payment
      ? [
          { type: "text" as const, text: "REÇU DE PAIEMENT", bold: true },
          { type: "kv" as const, label: "Montant payé", value: formatFcfa(payment.montant) },
          { type: "kv" as const, label: "Moyen", value: payment.moyen === "WAVE" ? "Wave" : payment.moyen === "OM" ? "Orange Money" : "Espèces" },
          { type: "kv" as const, label: "Référence", value: payment.reference },
          { type: "kv" as const, label: "Date du paiement", value: formatDateTime(payment.paidAt ?? payment.createdAt) },
          { type: "kv" as const, label: "Payé par", value: payment.payePar ?? facture.logement.name },
          { type: "space" as const, h: 6 },
          { type: "text" as const, text: "Merci pour votre paiement. Ce reçu tient lieu de justificatif." },
        ]
      : [
          { type: "space" as const, h: 6 },
          { type: "text" as const, text: "À payer via Wave ou Orange Money depuis l'application SmartOne, ou en espèces auprès du syndic." },
        ]),
  ];

  const pdf = buildPdf(content, `SmartOne — ${facture.logement.residence.name} — ${FACTURE_TYPE_LABELS[facture.type] ?? facture.type} ${facture.mois}`);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="facture-${facture.type}-${facture.mois}.pdf"`,
    },
  });
}
