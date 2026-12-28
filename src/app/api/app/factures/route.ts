import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";

/** GET /api/app/factures — toutes les factures des logements du résident. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const factures = await db.facture.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { select: { name: true } }, payments: { orderBy: { date: "desc" } } },
    orderBy: [{ mois: "desc" }, { type: "asc" }],
    take: 60,
  });

  return jsonOk({
    factures: factures.map((f) => ({
      id: f.id,
      logementName: f.logement.name,
      type: f.type,
      mois: f.mois,
      label: f.label,
      detail: f.detail,
      montant: f.montant,
      statut: f.statut,
      dateEcheance: f.dateEcheance.toISOString().slice(0, 10),
      payment: f.payments[0]
        ? { moyen: f.payments[0]!.moyen, reference: f.payments[0]!.reference, date: f.payments[0]!.date.toISOString() }
        : null,
    })),
  });
}
