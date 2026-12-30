// ─────────────────────────────────────────────────────────────
// SUPERADMIN — FACTURATION DES ORGANISATIONS (School / Business).
// GET → toutes les organisations + abonnement + factures (retard calculé)
// POST { organisationId, plan, prixUnitaire, remise } → assigner une formule
//      et générer la facture du mois courant.
// PATCH → markPaid (Wave/OM/Virement), relance (notification + wa.me),
//         remise (%), suspend/reactivate l'abonnement, facture d'un mois.
// Retard : IMPAYE non payée à dueAt → EN_RETARD ; J+15 → accès produit
// suspendu automatiquement (voir requireMembre dans src/core/org.ts).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";

function dueDateForMois(mois: string): Date {
  // 1er jour du mois suivant + 15 jours de délai de grâce.
  const y = Number(mois.slice(0, 4));
  const m = Number(mois.slice(5, 7));
  return new Date(y, m, 16);
}

function fmtFacture(f: {
  id: string;
  mois: string;
  montant: number;
  uniteCount: number;
  remise: number;
  status: string;
  dueAt: Date;
  payeAt: Date | null;
  moyen: string | null;
  reference: string | null;
  organisationId: string;
}) {
  const now = new Date();
  const grace = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);
  const enRetard = f.status === "IMPAYE" && f.dueAt < now;
  const suspendu = f.status === "IMPAYE" && f.dueAt < grace;
  return {
    id: f.id,
    organisationId: f.organisationId,
    mois: f.mois,
    montant: f.montant,
    uniteCount: f.uniteCount,
    remise: f.remise,
    status: f.status,
    enRetard,
    suspendu,
    dueAt: f.dueAt.toISOString(),
    payeAt: f.payeAt ? f.payeAt.toISOString() : null,
    moyen: f.moyen,
    reference: f.reference,
  };
}

/** Nombre d'unités facturables d'une organisation (élèves / employés). */
async function uniteCountOf(org: { id: string; type: string }): Promise<{ count: number; label: string }> {
  if (org.type === "SCHOOL") {
    const count = await db.eleve.count({ where: { organisationId: org.id, statut: "ACTIVE" } });
    return { count, label: "élève" };
  }
  if (org.type === "BUSINESS") {
    const count = await db.employe.count({ where: { organisationId: org.id, active: true } });
    return { count, label: "employé" };
  }
  const count = await db.unite.count({ where: { organisationId: org.id, type: "LOGEMENT", active: true } });
  return { count, label: "logement" };
}

async function membreIds(organisationId: string): Promise<string[]> {
  const membres = await db.membreOrganisation.findMany({
    where: { organisationId, status: "ACTIVE", role: { in: ["DIRECTEUR", "PATRON", "MANAGER"] } },
    select: { userId: true },
  });
  return [...new Set(membres.map((m) => m.userId))];
}

export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const orgs = await db.organisation.findMany({
    where: { type: { in: ["SCHOOL", "BUSINESS"] } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      abonnementOrg: {
        select: { id: true, plan: true, uniteLabel: true, prixUnitaire: true, status: true, startsAt: true, endsAt: true },
      },
      facturesOrg: { orderBy: { mois: "desc" }, take: 12 },
    },
  });

  const payload = await Promise.all(
    orgs.map(async (o) => {
      const { count, label } = await uniteCountOf(o);
      return {
        id: o.id,
        name: o.name,
        type: o.type,
        status: o.status,
        uniteLabel: label,
        uniteCount: count,
        abonnement: o.abonnementOrg
          ? {
              id: o.abonnementOrg.id,
              plan: o.abonnementOrg.plan,
              uniteLabel: o.abonnementOrg.uniteLabel,
              prixUnitaire: o.abonnementOrg.prixUnitaire,
              status: o.abonnementOrg.status,
              startsAt: o.abonnementOrg.startsAt.toISOString(),
              endsAt: o.abonnementOrg.endsAt ? o.abonnementOrg.endsAt.toISOString() : null,
            }
          : null,
        factures: o.facturesOrg.map(fmtFacture),
        impayes: o.facturesOrg.filter((f) => f.status === "IMPAYE").length,
      };
    })
  );

  return jsonOk({ orgs: payload });
}

export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const organisationId = typeof body?.organisationId === "string" ? body.organisationId : "";
  const plan = ["TRIAL", "STANDARD", "PREMIUM"].includes(body?.plan) ? (body.plan as string) : "STANDARD";
  const prixUnitaire = Math.max(0, Number(body?.prixUnitaire) || 0);
  const remise = Math.min(100, Math.max(0, Number(body?.remise) || 0));
  if (!organisationId) return jsonError("organisationId requis", 400);
  const org = await db.organisation.findUnique({ where: { id: organisationId } });
  if (!org) return jsonError("Organisation introuvable", 404);

  const { count, label } = await uniteCountOf(org);
  const now = new Date();
  const mois = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const montant = Math.round(prixUnitaire * count * (1 - remise / 100));

  const abonnement = await db.abonnementOrg.upsert({
    where: { organisationId },
    create: { organisationId, plan, prixUnitaire, uniteLabel: label, status: "ACTIVE", startsAt: now },
    update: { plan, prixUnitaire, uniteLabel: label, status: "ACTIVE" },
  });

  const facture = await db.factureOrg.upsert({
    where: { organisationId_mois: { organisationId, mois } },
    create: {
      organisationId,
      abonnementId: abonnement.id,
      mois,
      montant,
      uniteCount: count,
      remise,
      dueAt: dueDateForMois(mois),
    },
    update: { abonnementId: abonnement.id, montant, uniteCount: count, remise },
  });

  await notifyUsers({
    userIds: await membreIds(organisationId),
    title: "Nouvel abonnement SmartOne",
    body: `Formule ${plan} activée pour ${org.name} : ${prixUnitaire.toLocaleString("fr-FR")} F/${label}${count ? ` × ${count}` : ""} — facture du mois ${mois} : ${montant.toLocaleString("fr-FR")} F.`,
    type: "INFO",
  });

  return jsonOk({ abonnement: { id: abonnement.id, plan, prixUnitaire }, facture: fmtFacture(facture) }, 201);
}

export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const action = typeof body?.action === "string" ? body.action : "";

  // ── Marquer une facture payée (Wave / OM / Virement / Cash) ──
  if (action === "markPaid") {
    const factureId = typeof body?.factureId === "string" ? body.factureId : "";
    const moyen = ["WAVE", "OM", "VIREMENT", "CASH"].includes(body?.moyen) ? (body.moyen as string) : "CASH";
    const reference = typeof body?.reference === "string" && body.reference ? body.reference : `MAN-${Date.now()}`;
    const facture = await db.factureOrg.findUnique({
      where: { id: factureId },
      include: { organisation: { select: { name: true } } },
    });
    if (!facture) return jsonError("Facture introuvable", 404);
    const updated = await db.factureOrg.update({
      where: { id: factureId },
      data: { status: "PAYE", payeAt: new Date(), moyen, reference },
    });
    await notifyUsers({
      userIds: await membreIds(facture.organisationId),
      title: "Paiement reçu",
      body: `Facture ${facture.mois} de ${facture.organisation.name} réglée (${updated.montant.toLocaleString("fr-FR")} F via ${moyen}). Merci !`,
      type: "INFO",
    });
    return jsonOk({ facture: fmtFacture(updated) });
  }

  // ── Relance d'une facture impayée (notification + lien WhatsApp) ──
  if (action === "relance") {
    const factureId = typeof body?.factureId === "string" ? body.factureId : "";
    const facture = await db.factureOrg.findUnique({
      where: { id: factureId },
      include: { organisation: { select: { name: true } } },
    });
    if (!facture) return jsonError("Facture introuvable", 404);
    const resp = await db.membreOrganisation.findMany({
      where: {
        organisationId: facture.organisationId,
        status: "ACTIVE",
        role: { in: ["DIRECTEUR", "PATRON", "MANAGER"] },
      },
      select: { user: { select: { phone: true } } },
    });
    const joursRetard = Math.max(0, Math.floor((Date.now() - facture.dueAt.getTime()) / 86_400_000));
    await notifyUsers({
      userIds: await membreIds(facture.organisationId),
      title: "Relance de paiement",
      body: `Facture ${facture.mois} de ${facture.organisation.name} : ${facture.montant.toLocaleString("fr-FR")} F${joursRetard ? ` — en retard de ${joursRetard} jour(s)` : ""}. Régularisez pour éviter la suspension de l'accès.`,
      type: "FACTURE",
      push: true,
    });
    return jsonOk({
      relance: true,
      joursRetard,
      phones: resp.map((r) => r.user.phone),
      waMessage: `SmartOne : votre facture ${facture.mois} (${facture.montant.toLocaleString("fr-FR")} F) pour ${facture.organisation.name} est en attente de paiement${joursRetard ? ` depuis ${joursRetard} jour(s)` : ""}. Merci de régulariser pour éviter la suspension.`,
    });
  }

  // ── Remise (%) sur une facture (code promo, école pilote, 1er mois gratuit…) ──
  if (action === "remise") {
    const factureId = typeof body?.factureId === "string" ? body.factureId : "";
    const remise = Math.min(100, Math.max(0, Number(body?.remise) || 0));
    const facture = await db.factureOrg.findUnique({ where: { id: factureId }, include: { abonnement: true } });
    if (!facture) return jsonError("Facture introuvable", 404);
    const base = facture.uniteCount * (facture.abonnement?.prixUnitaire ?? 0);
    const montant = Math.round(base * (1 - remise / 100));
    const updated = await db.factureOrg.update({ where: { id: factureId }, data: { remise, montant } });
    return jsonOk({ facture: fmtFacture(updated) });
  }

  // ── Suspendre / réactiver un abonnement ──
  if (action === "suspend" || action === "reactivate") {
    const organisationId = typeof body?.organisationId === "string" ? body.organisationId : "";
    const abonnement = await db.abonnementOrg.findUnique({
      where: { organisationId },
      include: { organisation: { select: { name: true } } },
    });
    if (!abonnement) return jsonError("Aucun abonnement pour cette organisation", 404);
    const updated = await db.abonnementOrg.update({
      where: { id: abonnement.id },
      data: { status: action === "suspend" ? "SUSPENDED" : "ACTIVE" },
    });
    await notifyUsers({
      userIds: await membreIds(organisationId),
      title: action === "suspend" ? "Abonnement suspendu" : "Abonnement réactivé",
      body: action === "suspend"
        ? `L'abonnement de ${abonnement.organisation.name} est suspendu par l'administration.`
        : `L'abonnement de ${abonnement.organisation.name} est de nouveau actif.`,
      type: "INFO",
    });
    return jsonOk({ abonnement: { id: updated.id, status: updated.status } });
  }

  // ── Générer la facture d'un mois précis ──
  if (action === "factureMois") {
    const organisationId = typeof body?.organisationId === "string" ? body.organisationId : "";
    const mois = typeof body?.mois === "string" ? body.mois : "";
    if (!/^\d{4}-\d{2}$/.test(mois)) return jsonError("mois invalide (YYYY-MM)", 400);
    const abonnement = await db.abonnementOrg.findUnique({ where: { organisationId } });
    if (!abonnement) return jsonError("Aucun abonnement — assignez d'abord une formule", 404);
    const org = await db.organisation.findUnique({ where: { id: organisationId } });
    if (!org) return jsonError("Organisation introuvable", 404);
    const { count } = await uniteCountOf(org);
    const montant = Math.round(abonnement.prixUnitaire * count * (1 - (Number(body?.remise) || 0) / 100));
    const facture = await db.factureOrg.upsert({
      where: { organisationId_mois: { organisationId, mois } },
      create: {
        organisationId,
        abonnementId: abonnement.id,
        mois,
        montant,
        uniteCount: count,
        remise: Number(body?.remise) || 0,
        dueAt: dueDateForMois(mois),
      },
      update: { abonnementId: abonnement.id, montant, uniteCount: count },
    });
    return jsonOk({ facture: fmtFacture(facture) });
  }

  return jsonError("Action inconnue", 400);
}
