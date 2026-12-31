import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/factures/[id] — détail d'une facture du résident. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "factures");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const facture = await db.facture.findUnique({
    where: { id },
    include: { logement: { select: { name: true } }, payments: { orderBy: { createdAt: "desc" } } },
  });
  if (!facture || !logementIds.includes(facture.logementId)) return jsonError("Facture introuvable.", 404);

  return jsonOk({
    facture: {
      id: facture.id,
      logementName: facture.logement.name,
      type: facture.type,
      mois: facture.mois,
      label: facture.label,
      detail: facture.detail,
      montant: facture.montant,
      statut: facture.statut,
      dateEcheance: facture.dateEcheance.toISOString().slice(0, 10),
      payments: facture.payments.map((p) => ({
        moyen: p.moyen,
        reference: p.reference,
        montant: p.montant,
        status: p.status,
        date: (p.paidAt ?? p.createdAt).toISOString(),
      })),
    },
  });
}
