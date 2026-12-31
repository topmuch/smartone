import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/factures — toutes les factures des logements du résident. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "factures");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const factures = await db.facture.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { select: { name: true } }, payments: { orderBy: { createdAt: "desc" } } },
    orderBy: [{ mois: "desc" }, { type: "asc" }],
    take: 60,
  });

  return jsonOk({
    factures: factures.map((f) => {
      const paidPayment = [...f.payments].reverse().find((p) => p.status === "PAID");
      return {
        id: f.id,
        logementName: f.logement.name,
        type: f.type,
        mois: f.mois,
        label: f.label,
        detail: f.detail,
        montant: f.montant,
        statut: f.statut,
        dateEcheance: f.dateEcheance.toISOString().slice(0, 10),
        payment: paidPayment
          ? { moyen: paidPayment.moyen, reference: paidPayment.reference, date: (paidPayment.paidAt ?? paidPayment.createdAt).toISOString() }
          : null,
      };
    }),
  });
}
