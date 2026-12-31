import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { FACTURE_TYPES } from "@/lib/constants";
import { dateStr, monthStr } from "@/lib/amenities";
import { generatePaymentRef } from "@/lib/payments";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { requireResidenceModule } from "@/core/modules";

function defaultEcheance(mois: string): Date {
  const parts = mois.split("-").map(Number);
  const y = parts[0] ?? 2026;
  const m = parts[1] ?? 1;
  return new Date(Date.UTC(y, m, 5)); // 5 du mois suivant
}

/** GET /api/manager/factures?mois=YYYY-MM[&logementId=][&scope=month|logement|all] — tableau de bord + liste filtrée. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "factures");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const params = new URL(request.url).searchParams;
  const moisParam = params.get("mois");
  const scope = params.get("scope") === "logement" ? "logement" : params.get("scope") === "all" ? "all" : "month";
  const logementIdParam = params.get("logementId");
  const mois = /^\d{4}-\d{2}$/.test(moisParam ?? "") ? (moisParam as string) : monthStr();

  const housingExists = logementIdParam
    ? (await db.logement.findFirst({ where: { id: logementIdParam, residenceId: user.residenceId }, select: { id: true } })) !== null
    : false;
  if (logementIdParam && !housingExists) return jsonError("Logement introuvable dans votre résidence.", 404);

  const factures = await db.facture.findMany({
    where: {
      residenceId: user.residenceId,
      ...(scope === "month" ? { mois } : {}),
      ...(logementIdParam ? { logementId: logementIdParam } : {}),
    },
    include: { logement: { select: { name: true } }, payments: true },
    orderBy: [{ mois: "desc" }, { type: "asc" }, { logement: { name: "asc" } }],
    take: 400,
  });

  const totalDue = factures.reduce((a, f) => a + f.montant, 0);
  const totalPaid = factures.filter((f) => f.statut === "PAID").reduce((a, f) => a + f.montant, 0);
  const today = dateStr();
  const lateCount = factures.filter((f) => f.statut === "UNPAID" && f.dateEcheance.toISOString().slice(0, 10) < today).length;

  const housings = await db.logement.findMany({
    where: { residenceId: user.residenceId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return jsonOk({
    mois,
    stats: {
      totalDue,
      totalPaid,
      totalUnpaid: totalDue - totalPaid,
      lateCount,
      paidCount: factures.filter((f) => f.statut === "PAID").length,
      totalCount: factures.length,
    },
    logements: housings,
    factures: factures.map((f) => ({
      id: f.id,
      logementId: f.logementId,
      logementName: f.logement.name,
      type: f.type,
      mois: f.mois,
      label: f.label,
      detail: f.detail,
      montant: f.montant,
      statut: f.statut,
      dateEcheance: f.dateEcheance.toISOString().slice(0, 10),
      payments: f.payments.map((p) => ({ id: p.id, moyen: p.moyen, reference: p.reference, montant: p.montant, status: p.status, date: (p.paidAt ?? p.createdAt).toISOString() })),
    })),
  });
}

/**
 * POST /api/manager/factures — créer des factures.
 * Corps : { logementId, type, mois, montant, label?, detail?, dateEcheance? } (facture unitaire)
 * ou { mois, type, dateEcheance?, amounts: { logementId: montant } } (import par lot).
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "factures");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: {
    logementId?: string;
    type?: string;
    mois?: string;
    montant?: number;
    label?: string;
    detail?: string;
    dateEcheance?: string;
    amounts?: Record<string, number>;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const rawType = body.type?.trim();
  if (!rawType || !(Object.values(FACTURE_TYPES) as string[]).includes(rawType)) {
    return jsonError("Type de facture invalide (CHARGES, EAU ou ELECTRICITE).");
  }
  const type: string = rawType;
  const mois = /^\d{4}-\d{2}$/.test(body.mois ?? "") ? (body.mois as string) : monthStr();
  const echeance = /^\d{4}-\d{2}-\d{2}$/.test(body.dateEcheance ?? "") ? new Date(`${body.dateEcheance}T12:00:00.000Z`) : defaultEcheance(mois);

  const adminResidenceId: string = user.residenceId!;
  const logements = await db.logement.findMany({ where: { residenceId: adminResidenceId }, select: { id: true } });
  const validIds = new Set(logements.map((l) => l.id));

  async function upsertOne(logementId: string, montant: number, label?: string, detail?: string) {
    const existing = await db.facture.findUnique({ where: { logementId_type_mois: { logementId, type, mois } } });
    if (existing) {
      if (existing.statut === "PAID") return existing;
      return db.facture.update({
        where: { id: existing.id },
        data: { montant, label: label ?? existing.label, detail: detail ?? existing.detail, dateEcheance: echeance },
      });
    }
    return db.facture.create({
      data: { residenceId: adminResidenceId, logementId, type, mois, montant, label, detail, dateEcheance: echeance },
    });
  }

  let created = 0;
  let notified = 0;

  if (body.amounts && typeof body.amounts === "object") {
    // Import par lot
    for (const [logementId, rawAmount] of Object.entries(body.amounts)) {
      const montant = Math.max(0, Math.round(Number(rawAmount)));
      if (!validIds.has(logementId) || montant <= 0) continue;
      const f = await upsertOne(logementId, montant);
      created += 1;
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(logementId),
        title: `Nouvelle facture : ${FACTURE_TYPE_LABELS[type] ?? type}`,
        body: `${montant.toLocaleString("fr-FR")} FCFA — mois ${mois}, à payer avant le ${f.dateEcheance.toISOString().slice(0, 10)}. Payez par Wave ou Orange Money depuis Mes factures.`,
        type: "FACTURE",
      });
      notified += 1;
    }
  } else if (body.logementId && body.montant !== undefined) {
    if (!validIds.has(body.logementId)) return jsonError("Logement introuvable dans votre résidence.", 404);
    const montant = Math.max(0, Math.round(Number(body.montant)));
    if (montant <= 0) return jsonError("Le montant doit être supérieur à 0.");
    const f = await upsertOne(body.logementId, montant, body.label?.trim(), body.detail?.trim());
    created += 1;
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(body.logementId),
      title: `Nouvelle facture : ${FACTURE_TYPE_LABELS[type] ?? type}`,
      body: `${montant.toLocaleString("fr-FR")} FCFA — mois ${mois}, à payer avant le ${f.dateEcheance.toISOString().slice(0, 10)}.`,
      type: "FACTURE",
    });
    notified += 1;
  } else {
    return jsonError("Fournissez logementId + montant, ou amounts (import par lot).");
  }

  return jsonOk({ ok: true, created, notified }, 201);
}

/** PATCH /api/manager/factures — encaisser en espèces ou corriger le montant. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "factures");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  let body: { id?: string; action?: string; montant?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.id) return jsonError("Facture manquante.");

  const facture = await db.facture.findUnique({ where: { id: body.id } });
  if (!facture || facture.residenceId !== user.residenceId) return jsonError("Facture introuvable.", 404);

  if (body.action === "markPaid") {
    if (facture.statut === "PAID") return jsonError("Facture déjà payée.");
    await db.payment.create({
      data: {
        factureId: facture.id,
        moyen: "CASH",
        reference: generatePaymentRef("CASH"),
        status: "PAID",
        montant: facture.montant,
        payePar: `Encaissé par ${user.name}`,
        paidAt: new Date(),
        intent: "FACTURE",
      },
    });
    await db.facture.update({ where: { id: facture.id }, data: { statut: "PAID" } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(facture.logementId),
      title: "Paiement enregistré",
      body: `Votre facture ${FACTURE_TYPE_LABELS[facture.type] ?? facture.type} (${facture.mois}) a été réglée en espèces. Reçu disponible dans Mes factures.`,
      type: "FACTURE",
    });
    return jsonOk({ ok: true });
  }

  if (body.montant !== undefined && facture.statut === "UNPAID") {
    await db.facture.update({
      where: { id: facture.id },
      data: { montant: Math.max(0, Math.round(Number(body.montant))) },
    });
    return jsonOk({ ok: true });
  }

  return jsonError("Action inconnue.");
}

/** DELETE /api/manager/factures?id=... — supprimer une facture impayée. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "factures");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Facture manquante.");

  const facture = await db.facture.findUnique({ where: { id } });
  if (!facture || facture.residenceId !== user.residenceId) return jsonError("Facture introuvable.", 404);
  if (facture.statut === "PAID") return jsonError("Impossible de supprimer une facture payée.");

  await db.payment.deleteMany({ where: { factureId: id } });
  await db.facture.delete({ where: { id } });
  return jsonOk({ ok: true });
}
