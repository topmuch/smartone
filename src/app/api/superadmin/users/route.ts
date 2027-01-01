import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { normalizePhone } from "@/lib/utils";
import { ROLES } from "@/lib/constants";
import { generateReadablePassword, hashPassword } from "@/lib/passwords";
import { generateUniqueIdentifier } from "@/core/credentials";

const VALID_ROLES: string[] = [ROLES.RESIDENT, ROLES.GUARD, ROLES.MANAGER, ROLES.SUPERADMIN];

const ROLE_LABELS: Record<string, string> = {
  RESIDENT: "résident",
  GUARD: "gardien",
  MANAGER: "syndic",
  SUPERADMIN: "super-administrateur",
};

function validateEmail(email: string | undefined) {
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return undefined as never;
  return email.toLowerCase();
}

/** Liste de tous les utilisateurs avec leur résidence. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const users = await db.user.findMany({
    orderBy: [{ role: "asc" }, { createdAt: "desc" }],
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      role: true,
      isVerified: true,
      blocked: true,
      createdAt: true,
      residence: { select: { id: true, name: true, neighborhood: true } },
      membresOrganisations: {
        where: { status: "ACTIVE" },
        select: { role: true, organisation: { select: { name: true, type: true } } },
      },
      _count: { select: { sessions: true } },
    },
  });

  const payload = users.map((u) => ({
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email,
    role: u.role,
    isVerified: u.isVerified,
    blocked: u.blocked,
    createdAt: u.createdAt.toISOString(),
    residenceId: u.residence?.id ?? null,
    residenceName: u.residence ? `${u.residence.name} (${u.residence.neighborhood})` : null,
    organisations: u.membresOrganisations.map((m) => ({
      role: m.role,
      nom: m.organisation.name,
      type: m.organisation.type,
    })),
    activeSessions: u._count.sessions,
  }));

  return jsonOk({ users: payload });
}

/**
 * Créer un utilisateur avec un rôle choisi (dont superadmin).
 * Identifiants de connexion générés (email fourni ou identifiant généré + mot de
 * passe lisible) — retournés UNE fois pour être partagés par WhatsApp/email.
 */
export async function POST(request: Request) {
  const { error, user: admin } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; phone?: string; email?: string; role?: string; residenceId?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const rawPhone = body.phone?.trim();
  const role = body.role?.trim();
  const email = validateEmail(body.email?.trim());
  if (email === (undefined as never)) return jsonError("Adresse email invalide.");
  if (!name) return jsonError("Le nom est requis.");
  if (name.length > 80) return jsonError("Le nom est trop long (80 caractères max).");
  if (!rawPhone) return jsonError("Le numéro de téléphone est requis.");
  if (!role || !VALID_ROLES.includes(role)) {
    return jsonError("Rôle invalide (RÉSIDENT, GARDIEN, SYNDIC ou SUPERADMIN).");
  }
  if (role === ROLES.SUPERADMIN && admin.role !== ROLES.SUPERADMIN) {
    return jsonError("Seul un superadmin peut créer un superadmin.", 403);
  }

  const phone = normalizePhone(rawPhone);
  if (phone.replace(/\D/g, "").length < 9) {
    return jsonError("Numéro de téléphone invalide (format international attendu).");
  }

  const existing = await db.user.findUnique({ where: { phone } });
  if (existing) return jsonError("Un compte existe déjà avec ce numéro.", 409);
  if (email) {
    const emailTaken = await db.user.findUnique({ where: { email } });
    if (emailTaken) {
      return jsonError(`Cet email est déjà utilisé par le compte du numéro ${emailTaken.phone}.`, 409);
    }
  }

  let residenceId: string | null = null;
  if (role === ROLES.GUARD || role === ROLES.MANAGER) {
    if (!body.residenceId) return jsonError("La résidence est requise pour un gardien ou un syndic.");
    const residence = await db.residence.findUnique({ where: { id: body.residenceId } });
    if (!residence) return jsonError("Résidence introuvable.", 404);
    residenceId = residence.id;
  }

  // Identifiants de connexion : email fourni ou identifiant généré + mot de passe lisible.
  const login = email ?? (await generateUniqueIdentifier(name));
  const password = generateReadablePassword();
  const created = await db.user.create({
    data: {
      phone,
      name,
      email: login,
      passwordHash: await hashPassword(password),
      role,
      residenceId,
      isVerified: true,
    },
  });

  const roleLabel = ROLE_LABELS[role] ?? role;
  await notifyUsers({
    userIds: [created.id],
    title: "Bienvenue chez SmartOne",
    body: `Votre compte ${roleLabel} est prêt. Connectez-vous avec votre identifiant ${login} et le mot de passe transmis par l'administration.`,
    type: "INFO",
  });

  return jsonOk({ ok: true, id: created.id, credentials: { login, password } }, 201);
}

/** Modifier un utilisateur : nom, email, rôle, résidence, vérification. */
export async function PATCH(request: Request) {
  const { error, user: admin } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: {
    userId?: string;
    action?: string;
    name?: string;
    email?: string | null;
    role?: string;
    residenceId?: string | null;
    isVerified?: boolean;
    blocked?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.userId) return jsonError("Identifiant de l'utilisateur manquant.");
  const target = await db.user.findUnique({ where: { id: body.userId } });
  if (!target) return jsonError("Utilisateur introuvable.", 404);

  // Blocage / déblocage d'un compte (litige, fraude…) : les sessions sont
  // détruites immédiatement et toute nouvelle connexion est refusée.
  if (body.action === "block" || body.action === "unblock" || body.blocked !== undefined) {
    const blocked = body.action === "block" ? true : body.action === "unblock" ? false : Boolean(body.blocked);
    if (target.id === admin.id) return jsonError("Vous ne pouvez pas bloquer votre propre compte.");
    await db.$transaction([
      db.user.update({ where: { id: target.id }, data: { blocked } }),
      ...(blocked ? [db.session.deleteMany({ where: { userId: target.id } })] : []),
    ]);
    await notifyUsers({
      userIds: [target.id],
      title: blocked ? "Compte bloqué" : "Compte débloqué",
      body: blocked
        ? "Votre compte a été bloqué par l'administration SmartOne. Contactez le support pour régulariser votre situation."
        : "Votre compte a été débloqué — vous pouvez de nouveau vous connecter.",
      type: "INFO",
    });
    return jsonOk({ ok: true, blocked });
  }

  // (Ré)génération des identifiants : nouveau mot de passe + identifiant si
  // le compte n'en a pas. Retourné UNE fois, pour partage WhatsApp/email.
  if (body.action === "reset_credentials") {
    const login = target.email ?? (await generateUniqueIdentifier(target.name));
    const password = generateReadablePassword();
    await db.user.update({
      where: { id: target.id },
      data: { email: login, passwordHash: await hashPassword(password) },
    });
    await notifyUsers({
      userIds: [target.id],
      title: "Nouveaux identifiants de connexion",
      body: "Votre mot de passe SmartOne a été réinitialisé par l'administration. Contactez-la pour le recevoir.",
      type: "INFO",
    });
    return jsonOk({ ok: true, credentials: { login, password } });
  }

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) return jsonError("Le nom ne peut pas être vide.");
    data.name = name;
  }
  if (body.email !== undefined) {
    if (body.email === null || body.email === "") {
      data.email = null;
    } else {
      const email = validateEmail(body.email.trim());
      if (email === (undefined as never)) return jsonError("Adresse email invalide.");
      data.email = email;
    }
  }
  if (body.isVerified !== undefined) data.isVerified = Boolean(body.isVerified);

  if (body.role !== undefined && body.role !== target.role) {
    if (!VALID_ROLES.includes(body.role)) return jsonError("Rôle invalide.");
    if (body.role === ROLES.SUPERADMIN && admin.role !== ROLES.SUPERADMIN) {
      return jsonError("Seul un superadmin peut attribuer ce rôle.", 403);
    }
    if (target.id === admin.id && body.role !== ROLES.SUPERADMIN) {
      return jsonError("Vous ne pouvez pas retirer votre propre rôle d'administrateur.");
    }
    data.role = body.role;
    if (body.role === ROLES.GUARD || body.role === ROLES.MANAGER) {
      data.residenceId = body.residenceId ?? target.residenceId;
      if (!data.residenceId) return jsonError("La résidence est requise pour ce rôle.");
    } else {
      data.residenceId = null;
    }
  } else if (body.residenceId !== undefined && !data.role) {
    if (target.role !== ROLES.GUARD && target.role !== ROLES.MANAGER) {
      return jsonError("Seuls les gardiens et syndics sont rattachés à une résidence.");
    }
    if (body.residenceId === null) return jsonError("Ce rôle exige une résidence.");
    const residence = await db.residence.findUnique({ where: { id: body.residenceId } });
    if (!residence) return jsonError("Résidence introuvable.", 404);
    data.residenceId = residence.id;
  }

  await db.user.update({ where: { id: target.id }, data });
  return jsonOk({ ok: true });
}

/** Supprimer définitivement un utilisateur et TOUTES ses données.
 *  Ordre imposé par les contraintes d'intégrité (SQLite RESTRICT) :
 *  1. les petits-enfants (messages de conciergerie, affectations/paie des
 *     employés business, réponses vocales envoyées) ;
 *  2. les enfants directs (sessions, notifications, rattachements logement,
 *     signalements, petites annonces, demandes conciergerie, SOS, commandes,
 *     inscriptions événements, groupes, sondages, véhicules, séjours,
 *     événements créés, appartenances organisation, employés business,
 *     messages vocaux…) — leurs propres lignes cascade ensuite en base ;
 *  3. l'utilisateur lui-même.
 *  Les historiques d'audit (scans, journal unifié) sont conservés : leurs
 *  clés utilisateur passent à NULL (ON DELETE SET NULL) — le journal
 *  infalsifiable ne doit jamais perdre de lignes. */
export async function DELETE(request: Request) {
  const { error, user: admin } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant de l'utilisateur manquant.");
  if (id === admin.id) return jsonError("Vous ne pouvez pas supprimer votre propre compte.");

  const target = await db.user.findUnique({ where: { id } });
  if (!target) return jsonError("Utilisateur introuvable.", 404);

  try {
    await db.$transaction([
      // ── 1. Petits-enfants (sinon RESTRICT au delete des enfants) ──
      db.conciergerieMessage.deleteMany({ where: { demande: { authorId: id } } }),
      db.affectationEmploye.deleteMany({ where: { employe: { userId: id } } }),
      db.lignePaie.deleteMany({ where: { employe: { userId: id } } }),
      db.reponsesVocales.deleteMany({ where: { senderUserId: id } }),
      // ── 2. Enfants directs (cascade de leurs propres lignes en base) ──
      db.session.deleteMany({ where: { userId: id } }),
      db.notification.deleteMany({ where: { userId: id } }),
      db.logementMember.deleteMany({ where: { userId: id } }),
      db.report.deleteMany({ where: { authorId: id } }),
      db.classified.deleteMany({ where: { authorId: id } }),
      db.conciergerieDemande.deleteMany({ where: { authorId: id } }),
      db.sosAlerte.deleteMany({ where: { authorId: id } }),
      db.commande.deleteMany({ where: { userId: id } }),
      db.evenementInscription.deleteMany({ where: { userId: id } }),
      db.groupeMembre.deleteMany({ where: { userId: id } }),
      db.sondageVote.deleteMany({ where: { userId: id } }),
      db.vehicule.deleteMany({ where: { userId: id } }),
      db.sejour.deleteMany({ where: { ownerUserId: id } }),
      db.evenement.deleteMany({ where: { createdBy: id } }),
      db.groupe.deleteMany({ where: { createdBy: id } }),
      db.sondage.deleteMany({ where: { createdBy: id } }),
      db.membreOrganisation.deleteMany({ where: { userId: id } }),
      db.employe.deleteMany({ where: { userId: id } }),
      db.messagesVocaux.deleteMany({ where: { senderUserId: id } }),
      db.pushSubscription.deleteMany({ where: { userId: id } }),
      db.assistantMessage.deleteMany({ where: { userId: id } }),
      // ── 3. L'utilisateur ──
      db.user.delete({ where: { id } }),
    ]);
  } catch (e) {
    console.error("[superadmin/users] Échec de suppression:", e);
    return jsonError(
      "Suppression impossible : ce compte possède des données qui n'ont pas pu être nettoyées. Contactez le support technique.",
      500
    );
  }

  return jsonOk({ ok: true });
}
