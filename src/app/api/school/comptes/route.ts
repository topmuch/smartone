// ─────────────────────────────────────────────────────────────
// SCHOOL — Comptes de l'école (enseignants, gardiens). DIRECTEUR uniquement.
// GET  ?orgId → liste : nom, rôle, classe, statut (Actif/Suspendu/Corbeille),
//               dernière connexion, identifiant de connexion
// POST { orgId, name, role: ENSEIGNANT|GARDIEN, phone, email?, classeId? }
//      → compte + identifiants générés immédiatement (prenom.nom.nom-ecole@
//        domaine ou gardien.nom.nom-ecole@domaine, mot de passe temporaire
//        10 car. affiché UNE fois, changement obligatoire à la connexion)
// PATCH { orgId, userId, action: suspend|reactivate|trash|restore|regen }
//      suspend    → bloqué immédiatement, sessions supprimées, réactivable
//      trash      → corbeille 30 jours, restaurable par le directeur
//      regen      → nouveau mot de passe temporaire (l'ancien cesse aussitôt)
// Journalisé dans ActionLog ; aucun mot de passe n'est réaffiché après génération.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { CORBEILLE_JOURS, emailEnseignant, emailGardien, generateTempPassword, logAction, messageIdentifiants } from "@/core/school-accounts";
import { normalizePhone } from "@/lib/utils";
import { checkIdentityConflict } from "@/core/credentials";
import { hashPassword } from "@/lib/passwords";

const COMPTE_ROLES = ["ENSEIGNANT", "GARDIEN"];

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true, deletedAt: true } });
  if (!org || org.deletedAt) return jsonError("École introuvable", 404);

  const membres = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, role: { in: ["DIRECTEUR", ...COMPTE_ROLES] } },
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, blocked: true, lastLoginAt: true, deletedAt: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const classeIds = membres
    .map((m) => {
      try {
        const meta = JSON.parse(m.meta || "{}") as { classeId?: string };
        return meta.classeId ?? null;
      } catch {
        return null;
      }
    })
    .filter((v): v is string => Boolean(v));
  const classes = classeIds.length
    ? await db.unite.findMany({ where: { id: { in: classeIds } }, select: { id: true, name: true } })
    : [];
  const classeById = new Map(classes.map((c) => [c.id, c.name]));

  const now = Date.now();
  return jsonOk({
    comptes: membres.map((m) => {
      let classeId: string | null = null;
      try {
        const meta = JSON.parse(m.meta || "{}") as { classeId?: string };
        classeId = meta.classeId ?? null;
      } catch {}
      return {
        userId: m.userId,
        name: m.user.name,
        role: m.role,
        roleLabel: m.role === "DIRECTEUR" ? "Directeur" : m.role === "ENSEIGNANT" ? "Enseignant" : "Gardien",
        classeId,
        classeName: classeId ? classeById.get(classeId) ?? null : null,
        login: m.user.email,
        phone: m.user.phone,
        statut: m.user.deletedAt ? "CORBEILLE" : m.user.blocked ? "SUSPENDU" : "ACTIF",
        lastLoginAt: m.user.lastLoginAt?.toISOString() ?? null,
        deletedAt: m.user.deletedAt?.toISOString() ?? null,
        joursRestants: m.user.deletedAt
          ? Math.max(0, CORBEILLE_JOURS - Math.floor((now - m.user.deletedAt.getTime()) / 86_400_000))
          : null,
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const role = typeof body?.role === "string" ? body.role : "";
  const phoneRaw = typeof body?.phone === "string" ? body.phone.trim() : "";
  const emailFourni = typeof body?.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
  const classeId = typeof body?.classeId === "string" && body.classeId ? body.classeId : null;
  if (!orgId || !name || !phoneRaw) return jsonError("orgId, nom et téléphone WhatsApp requis", 400);
  if (!COMPTE_ROLES.includes(role)) return jsonError("Rôle invalide : Enseignant ou Gardien.", 400);
  if (role === "ENSEIGNANT" && !classeId) return jsonError("Classe rattachée obligatoire pour un enseignant.", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true, deletedAt: true } });
  if (!org || org.deletedAt) return jsonError("École introuvable", 404);

  if (classeId) {
    const classe = await db.unite.findUnique({ where: { id: classeId } });
    if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") return jsonError("Classe invalide", 400);
  }

  const phone = normalizePhone(phoneRaw);
  // Un numéro = une personne : rattachement jamais silencieux.
  const conflict = await checkIdentityConflict(phone, emailFourni);
  if (conflict) return jsonError(conflict, 409);
  const phoneTaken = await db.user.findUnique({ where: { phone }, select: { name: true, email: true } });
  if (phoneTaken) {
    return jsonError(
      `Le numéro ${phone} appartient déjà au compte de ${phoneTaken.name} (${phoneTaken.email ?? "sans email"}). Deux personnes ne partagent pas de numéro.`,
      409
    );
  }
  if (emailFourni) {
    const emailTaken = await db.user.findUnique({ where: { email: emailFourni }, select: { id: true } });
    if (emailTaken) return jsonError(`L'email ${emailFourni} est déjà utilisé par un autre compte.`, 409);
  }

  // Identifiant généré sur le domaine de la plateforme (décision validée) :
  // prenom.nom.nom-ecole@… pour un enseignant, gardien.nom.nom-ecole@… pour un gardien.
  const login = emailFourni ?? (role === "ENSEIGNANT" ? await emailEnseignant(name, org.name) : await emailGardien(name, org.name));
  const password = generateTempPassword();

  const compte = await db.user.create({
    data: {
      phone,
      name,
      email: login,
      passwordHash: await hashPassword(password),
      role: "MEMBRE",
      isVerified: true,
      mustChangePassword: true,
    },
  });
  await db.membreOrganisation.create({
    data: {
      organisationId: orgId,
      userId: compte.id,
      role,
      status: "ACTIVE",
      meta: JSON.stringify({ classeId }),
    },
  });
  await logAction({
    actorId: user.id, actorName: user.name, action: "CREATE_ACCOUNT",
    targetUser: name, orgId, orgName: org.name,
    detail: { role, login, classeId },
  });

  return jsonOk(
    {
      compte: { userId: compte.id, name, role, login },
      credentials: {
        login,
        password,
        message: messageIdentifiants({ name, login, password, space: `Smart School — ${org.name}` }),
      },
    },
    201
  );
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const userId = typeof body?.userId === "string" ? body.userId : null;
  const action = typeof body?.action === "string" ? body.action : "";
  if (!orgId || !userId || !action) return jsonError("orgId, userId et action requis", 400);
  if (!["suspend", "reactivate", "trash", "restore", "regen"].includes(action)) return jsonError("Action inconnue.", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true, deletedAt: true } });
  if (!org || org.deletedAt) return jsonError("École introuvable", 404);
  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId } },
    include: { user: { select: { id: true, name: true, email: true, blocked: true, deletedAt: true, role: true } } },
  });
  if (!membre || !COMPTE_ROLES.includes(membre.role)) {
    return jsonError("Compte introuvable dans votre école (enseignants et gardiens uniquement).", 404);
  }
  const cible = membre.user;

  if (action === "suspend" || action === "reactivate") {
    if (cible.deletedAt) return jsonError("Ce compte est en corbeille — restaurez-le d'abord.", 409);
    const blocked = action === "suspend";
    await db.user.update({ where: { id: userId }, data: { blocked } });
    if (blocked) await db.session.deleteMany({ where: { userId } });
    await logAction({
      actorId: user.id, actorName: user.name,
      action: blocked ? "SUSPEND_ACCOUNT" : "REACTIVATE_ACCOUNT",
      targetUser: cible.name, orgId, orgName: org.name,
    });
    return jsonOk({ ok: true, statut: blocked ? "SUSPENDU" : "ACTIF" });
  }

  if (action === "trash") {
    if (cible.deletedAt) return jsonError("Déjà en corbeille.", 409);
    await db.$transaction([
      db.user.update({ where: { id: userId }, data: { blocked: true, deletedAt: new Date() } }),
      db.session.deleteMany({ where: { userId } }),
    ]);
    await logAction({
      actorId: user.id, actorName: user.name, action: "TRASH_ACCOUNT",
      targetUser: cible.name, orgId, orgName: org.name,
    });
    return jsonOk({ ok: true, corbeille: true });
  }

  if (action === "restore") {
    if (!cible.deletedAt) return jsonError("Ce compte n'est pas en corbeille.", 409);
    await db.user.update({ where: { id: userId }, data: { blocked: false, deletedAt: null } });
    await logAction({
      actorId: user.id, actorName: user.name, action: "RESTORE_ACCOUNT",
      targetUser: cible.name, orgId, orgName: org.name,
    });
    return jsonOk({ ok: true, restored: true });
  }

  // regen : nouveau mot de passe temporaire — l'ancien cesse immédiatement.
  if (!cible.email) return jsonError("Ce compte n'a pas d'identifiant email.", 400);
  const password = generateTempPassword();
  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true },
  });
  await db.session.deleteMany({ where: { userId } });
  await logAction({
    actorId: user.id, actorName: user.name, action: "REGEN_CREDENTIALS",
    targetUser: cible.name, orgId, orgName: org.name, detail: { login: cible.email },
  });
  return jsonOk({
    credentials: {
      login: cible.email,
      password,
      message: messageIdentifiants({ name: cible.name, login: cible.email, password, space: `Smart School — ${org.name}` }),
    },
  });
}
