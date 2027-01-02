// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Organisations multi-produits (Smart School / Smart Business).
// GET    ?type=SCHOOL|BUSINESS → organisations + responsables (nom, tél,
//         rôle, identifiant) + compteurs (classes, élèves, boutiques, employés).
// DELETE ?id=…                 → suppression DÉFINITIVE d'un commerce
//         (Smart Business) : boutiques, produits, employés, paie, horaires,
//         journal des scans, invitations, factures, abonnements, modules —
//         puis les comptes créés uniquement pour ce commerce. Les écoles
//         gardent leur corbeille dédiée (onglet Écoles, action « purger »).
// La création passe par POST /api/core/organisations (superadmin uniquement).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { ROLE_LABELS, parseOrgConfig } from "@/core/org";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const type = new URL(request.url).searchParams.get("type");
  const where =
    type === "SCHOOL" || type === "BUSINESS"
      ? { type }
      : { type: { in: ["SCHOOL", "BUSINESS"] } };

  const orgs = await db.organisation.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      membres: {
        where: { status: "ACTIVE" },
        include: { user: { select: { id: true, name: true, phone: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { eleves: true, unites: true, employes: true } },
    },
  });

  const organisations = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    type: o.type,
    neighborhood: o.neighborhood,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    config: parseOrgConfig(o.config),
    responsables: o.membres.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      phone: m.user.phone,
      email: m.user.email,
      role: m.role,
      roleLabel: ROLE_LABELS[m.role] ?? m.role,
    })),
    nbEleves: o._count.eleves,
    nbUnites: o._count.unites,
    nbEmployes: o._count.employes,
  }));

  return jsonOk({ organisations });
}

/** Suppression DÉFINITIVE d'un commerce (BUSINESS) : tout, tout de suite —
 *  mêmes règles que la purge école. Les comptes créés uniquement pour ce
 *  commerce sont supprimés ; les comptes partagés (autre organisation,
 *  logement) sont conservés, simplement détachés. */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de l'organisation manquant.");

  const org = await db.organisation.findUnique({ where: { id }, select: { id: true, name: true, type: true } });
  if (!org) return jsonError("Organisation introuvable.", 404);
  if (org.type !== "BUSINESS") {
    return jsonError(
      "Les écoles se suppriment depuis l'onglet Écoles (corbeille de 30 jours puis purge définitive).",
      400
    );
  }

  // Comptes membres AVANT suppression (nettoyage individuel ensuite).
  const membres = await db.membreOrganisation.findMany({
    where: { organisationId: id },
    select: { userId: true },
  });
  const memberUserIds = [...new Set(membres.map((m) => m.userId).filter((v): v is string => Boolean(v)))];

  try {
    await db.$transaction([
      // ── Paie : lignes puis périodes (contrainte d'intégrité) ──
      db.lignePaie.deleteMany({ where: { periode: { organisationId: id } } }),
      db.lignePaie.deleteMany({ where: { employe: { organisationId: id } } }),
      db.periodePaie.deleteMany({ where: { organisationId: id } }),
      // ── Employés : affectations, indisponibilités, comptes employés ──
      db.affectationEmploye.deleteMany({ where: { employe: { organisationId: id } } }),
      db.indisponibiliteEmploye.deleteMany({ where: { employe: { organisationId: id } } }),
      db.employe.deleteMany({ where: { organisationId: id } }),
      // ── Boutiques (unités) : statuts journaliers du jour ──
      db.statutBoutiqueJour.deleteMany({ where: { unite: { organisationId: id } } }),
      // ── JOURNAL DES SCANS + invitations — preuves comprises
      //    (règle « tout supprimer » de la purge définitive) ──
      db.scans.deleteMany({ where: { organisationId: id } }),
      db.invites.deleteMany({ where: { organisationId: id } }),
      // ── Facturation, abonnements, messages vocaux ──
      db.reponsesVocales.deleteMany({ where: { message: { organisationId: id } } }),
      db.messagesVocaux.deleteMany({ where: { organisationId: id } }),
      db.factureOrg.deleteMany({ where: { organisationId: id } }),
      db.abonnementOrg.deleteMany({ where: { organisationId: id } }),
      // ── Structure : boutiques puis organisation ──
      db.unite.deleteMany({ where: { organisationId: id } }),
      db.membreOrganisation.deleteMany({ where: { organisationId: id } }),
      db.organisation.delete({ where: { id } }),
    ]);
  } catch (e) {
    console.error("[superadmin/organisations] Échec de suppression:", e);
    return jsonError(
      "Suppression impossible : ce commerce possède des données qui n'ont pas pu être nettoyées. Contactez le support technique.",
      500
    );
  }

  // ── Modules / packs (clés organisation:<id>, sans contrainte SQL) ──
  await db.orgModule.deleteMany({ where: { orgKey: `organisation:${id}` } }).catch(() => undefined);
  await db.orgPack.deleteMany({ where: { orgKey: `organisation:${id}` } }).catch(() => undefined);

  // ── Comptes créés uniquement pour ce commerce : supprimés définitivement.
  //    Les comptes partagés (autre organisation, logement cité) sont
  //    conservés — plus aucune donnée du commerce ne leur est accessible. ──
  let comptesSupprimes = 0;
  for (const userId of memberUserIds) {
    const [autresOrgs, logements, tuteurs] = await Promise.all([
      db.membreOrganisation.count({ where: { userId } }),
      db.logementMember.count({ where: { userId } }),
      db.tuteur.count({ where: { userId } }),
    ]);
    if (autresOrgs > 0 || logements > 0 || tuteurs > 0) continue;
    try {
      await db.$transaction([
        db.session.deleteMany({ where: { userId } }),
        db.pushSubscription.deleteMany({ where: { userId } }),
        db.notification.deleteMany({ where: { userId } }),
        db.user.delete({ where: { id: userId } }),
      ]);
      comptesSupprimes += 1;
    } catch {
      // Autres références (scans cité, commandes…) : compte conservé,
      // déjà détaché du commerce — aucune donnée n'est plus accessible.
    }
  }

  return jsonOk({ ok: true, comptesSupprimes });
}
