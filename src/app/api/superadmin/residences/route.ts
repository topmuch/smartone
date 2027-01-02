import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomChars(length: number) {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
  }
  return out;
}

/** Code de rattachement lisible basé sur le nom : ex "PAL-4X9K2Q" (unique). */
async function generateJoinCode(name: string): Promise<string> {
  const stripped = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  const base = (stripped.slice(0, 3) || "RES").padEnd(3, "X");
  for (let i = 0; i < 25; i++) {
    const code = `${base}-${randomChars(4)}`;
    const exists = await db.residence.findUnique({ where: { joinCode: code } });
    if (!exists) return code;
  }
  return `${base}-${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

async function getResidence(id: string) {
  return db.residence.findUnique({ where: { id }, include: { subscription: true } });
}

/** Liste des résidences avec compteurs et syndics. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const residences = await db.residence.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      housings: { select: { id: true } },
      users: { where: { role: "MANAGER" }, select: { id: true, name: true } },
      subscription: { select: { id: true, plan: true, status: true, endsAt: true } },
    },
  });

  const payload = residences.map((r) => ({
    id: r.id,
    name: r.name,
    neighborhood: r.neighborhood,
    address: r.address,
    joinCode: r.joinCode,
    status: r.status,
    subscription: r.subscription
      ? {
          plan: r.subscription.plan,
          status: r.subscription.status,
          endsAt: r.subscription.endsAt ? r.subscription.endsAt.toISOString() : null,
        }
      : null,
    logementsCount: r.housings.length,
    managers: r.users.map((u) => u.name),
  }));

  return jsonOk({ residences: payload });
}

/** Créer une résidence avec code de rattachement unique généré côté serveur. */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; neighborhood?: string; address?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const neighborhood = body.neighborhood?.trim();
  const address = body.address?.trim();
  if (!name || !neighborhood || !address) {
    return jsonError("Le nom, le quartier et l'adresse sont requis.");
  }
  if (name.length > 100) return jsonError("Le nom est trop long (100 caractères max).");

  const joinCode = await generateJoinCode(name);
  const residence = await db.residence.create({
    data: { name, neighborhood, address, joinCode },
  });

  return jsonOk(
    {
      ok: true,
      id: residence.id,
      joinCode: residence.joinCode,
    },
    201
  );
}

/** Modifier une résidence ou régénérer son code de rattachement. */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: {
    id?: string;
    name?: string;
    neighborhood?: string;
    address?: string;
    action?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id) return jsonError("Identifiant de la résidence manquant.");
  const residence = await getResidence(body.id);
  if (!residence) return jsonError("Résidence introuvable.", 404);

  if (body.action === "regenerate") {
    const joinCode = await generateJoinCode(residence.name);
    await db.residence.update({ where: { id: residence.id }, data: { joinCode } });
    return jsonOk({ ok: true, joinCode });
  }

  if (body.action === "suspend" || body.action === "activate") {
    const status = body.action === "suspend" ? "SUSPENDED" : "ACTIVE";
    await db.residence.update({ where: { id: residence.id }, data: { status } });
    if (body.action === "suspend") {
      // Déconnexion immédiate des utilisateurs de la résidence (staff + résidents).
      await db.session.deleteMany({
        where: {
          user: {
            OR: [
              { residenceId: residence.id },
              { memberships: { some: { logement: { residenceId: residence.id } } } },
            ],
          },
        },
      });
      if (residence.subscription) {
        await db.subscription.update({
          where: { id: residence.subscription.id },
          data: { status: "SUSPENDED" },
        });
      }
    } else if (residence.subscription) {
      await db.subscription.update({
        where: { id: residence.subscription.id },
        data: { status: "ACTIVE" },
      });
    }
    return jsonOk({ ok: true, status });
  }

  const name = body.name?.trim();
  const neighborhood = body.neighborhood?.trim();
  const address = body.address?.trim();
  if (!name || !neighborhood || !address) {
    return jsonError("Le nom, le quartier et l'adresse sont requis.");
  }

  await db.residence.update({
    where: { id: residence.id },
    data: { name, neighborhood, address },
  });
  return jsonOk({ ok: true });
}

/** Supprimer une résidence — cascade COMPLÈTE.
 *  Même règle que la purge école : tout, tout de suite, sans étape préalable.
 *  Ordre imposé par les contraintes d'intégrité (SQLite RESTRICT) :
 *  1. petits-enfants (scans de réservation, états des lieux, messages
 *     conciergerie, paiements, avis, lignes de commande, inscriptions,
 *     votes, exceptions de personnel, événements maison) ;
 *  2. données rattachées aux logements (séjours, commandes, cours, SOS,
 *     matériel, personnel, factures, invitations, annonces, petites
 *     annonces, courses, véhicules, membres, journal des scans) ;
 *  3. données rattachées à la résidence (événements, groupes, sondages,
 *     espaces, sécurité, boutiques + produits, visiteurs) ;
 *  4. la résidence elle-même ;
 *  5. les comptes rattachés (gardiens, syndics, orphelins) : supprimés
 *     quand rien d'autre ne les référence, sinon détachés et déconnectés.
 *  Les résidents membres d'un logement perdent leur rattachement mais
 *  conservent leur compte (aucune donnée de la résidence n'y reste
 *  accessible). */
export async function DELETE(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de la résidence manquant.");

  const residence = await getResidence(id);
  if (!residence) return jsonError("Résidence introuvable.", 404);

  const logements = await db.logement.findMany({ where: { residenceId: id }, select: { id: true } });
  const logementIds = logements.map((l) => l.id);
  const inLogements = { in: logementIds };

  // Comptes rattachés AVANT suppression (staff + orphelins).
  const remainingUsers = await db.user.findMany({ where: { residenceId: id }, select: { id: true } });
  const staffUserIds = remainingUsers.map((u) => u.id);

  // Prestataires de cours de la résidence (paiements liés sans contrainte SQL).
  const prestataires = await db.coursPrestataire.findMany({ where: { residenceId: id }, select: { id: true } });
  const prestataireIds = prestataires.map((p) => p.id);

  try {
    await db.$transaction([
      // ── 1. Petits-enfants (sinon RESTRICT au delete des enfants) ──
      db.reservationScan.deleteMany({ where: { reservation: { logementId: inLogements } } }),
      db.etatDesLieux.deleteMany({ where: { sejour: { logementId: inLogements } } }),
      db.conciergerieMessage.deleteMany({ where: { demande: { residenceId: id } } }),
      db.payment.deleteMany({
        where: {
          OR: [
            { facture: { logementId: inLogements } },
            { commande: { OR: [{ logementId: inLogements }, { residenceId: id }] } },
            { demande: { residenceId: id } },
            { coursPrestataireId: { in: prestataireIds } },
          ],
        },
      }),
      db.coursAvis.deleteMany({ where: { reservation: { logementId: inLogements } } }),
      db.commandeLigne.deleteMany({ where: { commande: { logementId: inLogements } } }),
      db.evenementInscription.deleteMany({ where: { evenement: { residenceId: id } } }),
      db.groupeMembre.deleteMany({ where: { groupe: { residenceId: id } } }),
      db.sondageVote.deleteMany({ where: { logementId: inLogements } }),
      db.sondageVote.deleteMany({ where: { sondage: { residenceId: id } } }),
      db.staffException.deleteMany({ where: { staff: { ownerLogementId: inLogements } } }),
      db.maisonEvenement.deleteMany({ where: { logementId: inLogements } }),
      // ── 2. Enfants directs des logements ──
      db.reservation.deleteMany({ where: { logementId: inLogements } }),
      db.sejour.deleteMany({ where: { logementId: inLogements } }),
      db.commande.deleteMany({ where: { OR: [{ logementId: inLogements }, { residenceId: id }] } }),
      db.commandeRecurrente.deleteMany({ where: { logementId: inLogements } }),
      db.coursReservation.deleteMany({ where: { logementId: inLogements } }),
      db.coursPack.deleteMany({ where: { logementId: inLogements } }),
      db.coursPrestataire.deleteMany({ where: { residenceId: id } }),
      db.sosAlerte.deleteMany({ where: { logementId: inLogements } }),
      db.maisonDevice.deleteMany({ where: { logementId: inLogements } }),
      db.staffAssignment.deleteMany({ where: { logementId: inLogements } }),
      db.staffHoraire.deleteMany({ where: { logementId: inLogements } }),
      db.staffMember.deleteMany({ where: { ownerLogementId: inLogements } }),
      db.facture.deleteMany({ where: { logementId: inLogements } }),
      db.conciergerieDemande.deleteMany({ where: { residenceId: id } }),
      db.scan.deleteMany({ where: { logementId: inLogements } }),
      db.invitation.deleteMany({ where: { logementId: inLogements } }),
      db.visiteurSansQr.deleteMany({ where: { residenceId: id } }),
      db.classified.deleteMany({ where: { logementId: inLogements } }),
      db.shoppingItem.deleteMany({ where: { logementId: inLogements } }),
      db.vehicule.deleteMany({ where: { logementId: inLogements } }),
      db.logementMember.deleteMany({ where: { logementId: inLogements } }),
      // ── 3. Données rattachées à la résidence ──
      db.evenement.deleteMany({ where: { residenceId: id } }),
      db.groupe.deleteMany({ where: { residenceId: id } }),
      db.sondage.deleteMany({ where: { residenceId: id } }),
      db.espace.deleteMany({ where: { residenceId: id } }),
      db.securiteEvenement.deleteMany({ where: { residenceId: id } }),
      db.produit.deleteMany({ where: { boutique: { residenceId: id } } }),
      db.boutique.deleteMany({ where: { residenceId: id } }),
      // Modules / packs cité (clés residence:<id>, sans contrainte SQL)
      db.orgModule.deleteMany({ where: { orgKey: `residence:${id}` } }),
      db.orgPack.deleteMany({ where: { orgKey: `residence:${id}` } }),
      // ── 4. Annonces, signalements, abonnement, logements, résidence ──
      db.announcement.deleteMany({ where: { residenceId: id } }),
      db.report.deleteMany({ where: { residenceId: id } }),
      db.subscription.deleteMany({ where: { residenceId: id } }),
      db.logement.deleteMany({ where: { residenceId: id } }),
      db.residence.delete({ where: { id } }),
    ]);
  } catch (e) {
    console.error("[superadmin/residences] Échec de suppression:", e);
    return jsonError(
      "Suppression impossible : cette résidence possède des données qui n'ont pas pu être nettoyées. Contactez le support technique.",
      500
    );
  }

  // ── 5. Comptes rattachés (gardiens, syndics, orphelins) : supprimés
  //    si rien d'autre ne les référence, sinon détachés + déconnectés. ──
  let comptesSupprimes = 0;
  for (const userId of staffUserIds) {
    try {
      await db.$transaction([
        db.session.deleteMany({ where: { userId } }),
        db.pushSubscription.deleteMany({ where: { userId } }),
        db.notification.deleteMany({ where: { userId } }),
        db.assistantMessage.deleteMany({ where: { userId } }),
        db.user.delete({ where: { id: userId } }),
      ]);
      comptesSupprimes += 1;
    } catch {
      // Référencé ailleurs (autre résidence, organisation…) : le compte est
      // détaché et déconnecté — aucune donnée de cette résidence n'y reste.
      await db
        .$transaction([
          db.session.deleteMany({ where: { userId } }),
          db.user.update({ where: { id: userId }, data: { residenceId: null } }),
        ])
        .catch(() => undefined);
    }
  }

  return jsonOk({ ok: true, comptesSupprimes });
}
