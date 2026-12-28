import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { generatePaymentRef } from "@/lib/payments";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";

/** POST /api/app/factures/[id]/pay — paiement mobile (Wave / Orange Money, simulé en démo). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  let body: { moyen?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const moyen = body.moyen?.trim();
  if (moyen !== "WAVE" && moyen !== "OM") return jsonError("Moyen de paiement invalide (WAVE ou OM).");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const facture = await db.facture.findUnique({ where: { id }, include: { logement: true } });
  if (!facture || !logementIds.includes(facture.logementId)) return jsonError("Facture introuvable.", 404);
  if (facture.statut === "PAID") return jsonError("Facture déjà payée.");

  const reference = generatePaymentRef(moyen);
  await db.payment.create({
    data: { factureId: facture.id, moyen, reference, montant: facture.montant, payePar: user.name },
  });
  await db.facture.update({ where: { id: facture.id }, data: { statut: "PAID" } });

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(facture.logementId),
    title: "Paiement confirmé",
    body: `Facture ${FACTURE_TYPE_LABELS[facture.type] ?? facture.type} (${facture.mois}) payée : ${facture.montant.toLocaleString("fr-FR")} FCFA via ${moyen === "WAVE" ? "Wave" : "Orange Money"}. Réf : ${reference}.`,
    type: "FACTURE",
  });
  await notifyUsers({
    userIds: (
      await db.user.findMany({ where: { residenceId: facture.residenceId, role: "MANAGER" }, select: { id: true } })
    ).map((u) => u.id),
    title: "Encaissement reçu",
    body: `${facture.logement.name} a payé ${facture.montant.toLocaleString("fr-FR")} FCFA (${FACTURE_TYPE_LABELS[facture.type] ?? facture.type}, ${facture.mois}) via ${moyen === "WAVE" ? "Wave" : "Orange Money"}.`,
    type: "FACTURE",
  });

  return jsonOk({ ok: true, reference, montant: facture.montant });
}
