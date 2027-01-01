// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Écoles : création, gestion des comptes, corbeille.
// GET    ?view=list  → écoles actives + directeur + effectifs
// GET    ?view=trash → écoles en corbeille (date + jours restants)
// POST   { name, ville, contactPhone, contactEmail, directeurName, directeurPhone }
//        → école ACTIVE + compte DIRECTEUR avec identifiants générés
//          (direction.nom-ecole@domaine, mot de passe temporaire 10 car.) ;
//          à la première connexion le directeur DOIT changer son mot de passe.
// POST   { orgId, action, confirmName? }
//        suspend | reactivate | regen | trash | restore | purge
//   suspend    → école SUSPENDED : comptes bloqués à la connexion (login),
//                sessions supprimées immédiatement, données conservées
//   regen      → nouveau mot de passe temporaire du directeur (ancien invalide
//                immédiatement, sessions supprimées) — affiché une seule fois
//   trash      → corbeille 30 jours : disparition de la liste active, comptes
//                bloqués immédiatement, restaurable
//   restore    → école + comptes exactement comme avant
//   purge      → suppression définitive : taper le nom de l'école pour valider
// Aucun mot de passe n'est jamais réaffiché : on régénère, on ne récupère pas.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { checkIdentityConflict } from "@/core/credentials";
import {
  CORBEILLE_JOURS,
  emailDirecteur,
  generateTempPassword,
  logAction,
  messageIdentifiants,
  orgSlug,
} from "@/core/school-accounts";
import { normalizePhone } from "@/lib/utils";
import { hashPassword } from "@/lib/passwords";

const MEMBER_ROLES = ["DIRECTEUR", "ENSEIGNANT", "GARDIEN"];

/** Identifiants complets (email + mot de passe temporaire) pour un compte école. */
async function resetCredentials(user: { id: string; name: string; email: string | null }) {
  const password = generateTempPassword();
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true },
  });
  await db.session.deleteMany({ where: { userId: user.id } });
  return { login: user.email ?? "", password, message: messageIdentifiants({ name: user.name, login: user.email ?? "", password, space: "SmartOne" }) };
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const view = new URL(request.url).searchParams.get("view") ?? "list";

  if (view === "trash") {
    const trash = await db.organisation.findMany({
      where: { type: "SCHOOL", deletedAt: { not: null } },
      orderBy: { deletedAt: "desc" },
      select: {
        id: true, name: true, neighborhood: true, status: true, deletedAt: true,
        membres: { select: { user: { select: { name: true } } } },
      },
    });
    const now = Date.now();
    return jsonOk({
      ecoles: trash.map((o) => ({
        id: o.id,
        name: o.name,
        neighborhood: o.neighborhood,
        deletedAt: o.deletedAt?.toISOString() ?? null,
        joursRestants: o.deletedAt ? Math.max(0, CORBEILLE_JOURS - Math.floor((now - o.deletedAt.getTime()) / 86_400_000)) : 0,
        membres: o.membres.length,
      })),
    });
  }

  const ecoles = await db.organisation.findMany({
    where: { type: "SCHOOL", deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: {
      membres: {
        where: { status: "ACTIVE", role: { in: MEMBER_ROLES } },
        include: { user: { select: { id: true, name: true, email: true, blocked: true, lastLoginAt: true } } },
      },
      _count: { select: { eleves: true, unites: true } },
    },
  });

  return jsonOk({
    ecoles: ecoles.map((o) => {
      const directeur = o.membres.find((m) => m.role === "DIRECTEUR")?.user ?? null;
      const comptes = o.membres.filter((m) => m.userId && !m.user.blocked).length;
      const suspendus = o.membres.filter((m) => m.userId && m.user.blocked).length;
      return {
        id: o.id,
        name: o.name,
        neighborhood: o.neighborhood,
        status: o.status,
        createdAt: o.createdAt.toISOString(),
        directeur: directeur ? { name: directeur.name, email: directeur.email, blocked: directeur.blocked, lastLoginAt: directeur.lastLoginAt?.toISOString() ?? null } : null,
        eleves: o._count.eleves,
        classes: o._count.unites,
        comptes,
        suspendus,
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);

  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const action = typeof body?.action === "string" ? body.action : null;

  // ── Actions sur une école existante ──
  if (orgId && action) {
    const org = await db.organisation.findUnique({ where: { id: orgId } });
    if (!org || org.type !== "SCHOOL") return jsonError("École introuvable", 404);

    if (action === "suspend" || action === "reactivate") {
      if (org.deletedAt) return jsonError("Cette école est en corbeille — restaurez-la d'abord.", 409);
      const status = action === "suspend" ? "SUSPENDED" : "ACTIVE";
      await db.organisation.update({ where: { id: orgId }, data: { status } });
      if (action === "suspend") {
        const membres = await db.membreOrganisation.findMany({ where: { organisationId: orgId }, select: { userId: true } });
        await db.session.deleteMany({ where: { userId: { in: membres.map((m) => m.userId) } } });
      }
      await logAction({
        actorId: user.id, actorName: user.name, action: action === "suspend" ? "SUSPEND_SCHOOL" : "REACTIVATE_SCHOOL",
        orgId, orgName: org.name,
      });
      return jsonOk({ ok: true, status });
    }

    if (action === "regen") {
      const directeur = await db.membreOrganisation.findFirst({
        where: { organisationId: orgId, role: "DIRECTEUR" },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
      if (!directeur?.user?.email) return jsonError("Aucun directeur avec identifiant email sur cette école.", 404);
      const credentials = await resetCredentials(directeur.user);
      await logAction({
        actorId: user.id, actorName: user.name, action: "REGEN_CREDENTIALS",
        targetUser: directeur.user.name, orgId, orgName: org.name,
        detail: { login: credentials.login },
      });
      return jsonOk({ credentials, directeur: { name: directeur.user.name } });
    }

    if (action === "trash") {
      if (org.deletedAt) return jsonError("Déjà en corbeille.", 409);
      const membres = await db.membreOrganisation.findMany({
        where: { organisationId: orgId },
        include: { user: { select: { id: true, role: true, residenceId: true, blocked: true } } },
      });
      // Bloquent immédiatement les comptes dont l'école est le seul espace
      // (pas de logement cité, pas d'autre organisation) — la liste est
      // conservée dans le journal pour une restauration « exactement comme avant ».
      const bloqueIds: string[] = [];
      for (const m of membres) {
        if (!m.userId || m.user.blocked) continue;
        const [logements, autresOrgs] = await Promise.all([
          db.logementMember.count({ where: { userId: m.userId } }),
          db.membreOrganisation.count({ where: { userId: m.userId, organisationId: { not: orgId } } }),
        ]);
        if (logements === 0 && autresOrgs === 0 && m.user.role === "MEMBRE") {
          await db.user.update({ where: { id: m.userId }, data: { blocked: true } });
          bloqueIds.push(m.userId);
        }
      }
      await db.session.deleteMany({ where: { userId: { in: membres.map((m) => m.userId).filter(Boolean) } } });
      await db.organisation.update({ where: { id: orgId }, data: { deletedAt: new Date(), deletedById: user.id } });
      await logAction({
        actorId: user.id, actorName: user.name, action: "TRASH_SCHOOL", orgId, orgName: org.name,
        detail: { comptesBloques: bloqueIds },
      });
      return jsonOk({ ok: true, corbeille: true, comptesBloques: bloqueIds.length });
    }

    if (action === "restore") {
      if (!org.deletedAt) return jsonError("Cette école n'est pas en corbeille.", 409);
      await db.organisation.update({ where: { id: orgId }, data: { deletedAt: null, deletedById: null } });
      // Réactivation des comptes bloqués par la mise en corbeille (journalisés).
      const journaux = await db.actionLog.findMany({
        where: { orgId, action: "TRASH_SCHOOL" },
        orderBy: { createdAt: "desc" },
        take: 5,
      });
      const ids = journaux
        .map((j) => {
          try {
            const d = JSON.parse(j.detail) as { comptesBloques?: string[] };
            return d.comptesBloques ?? [];
          } catch {
            return [];
          }
        })
        .flat();
      if (ids.length > 0) {
        await db.user.updateMany({ where: { id: { in: [...new Set(ids)] } }, data: { blocked: false } });
      }
      await logAction({ actorId: user.id, actorName: user.name, action: "RESTORE_SCHOOL", orgId, orgName: org.name });
      return jsonOk({ ok: true, restored: true });
    }

    if (action === "purge") {
      if (!org.deletedAt) return jsonError("La suppression définitive se fait depuis la corbeille.", 409);
      if (typeof body?.confirmName !== "string" || body.confirmName.trim() !== org.name) {
        return jsonError(`Confirmation requise : tapez le nom exact de l'école (« ${org.name} »).`, 400);
      }
      const eleves = await db.eleve.findMany({ where: { organisationId: orgId }, select: { id: true } });
      const eleveIds = eleves.map((e) => e.id);
      await db.$transaction([
        db.tuteur.deleteMany({ where: { eleveId: { in: eleveIds } } }),
        db.personneAutorisee.deleteMany({ where: { eleveId: { in: eleveIds } } }),
        db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleveIds } } }),
        db.alerteNonArrive.deleteMany({ where: { organisationId: orgId } }),
        db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleveIds } } }),
        db.affectationBus.deleteMany({ where: { eleveId: { in: eleveIds } } }),
        db.eleve.deleteMany({ where: { organisationId: orgId } }),
        db.unite.deleteMany({ where: { organisationId: orgId } }),
        db.membreOrganisation.deleteMany({ where: { organisationId: orgId } }),
        db.anneeScolaire.deleteMany({ where: { organisationId: orgId } }),
        db.bus.deleteMany({ where: { organisationId: orgId } }),
        db.organisation.delete({ where: { id: orgId } }),
      ]);
      await logAction({ actorId: user.id, actorName: user.name, action: "PURGE_SCHOOL", orgId: null, orgName: org.name, detail: { eleves: eleveIds.length } });
      return jsonOk({ ok: true, purged: true });
    }

    return jsonError("Action inconnue.", 400);
  }

  // ── Création d'une école + compte DIRECTEUR avec identifiants générés ──
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const ville = typeof body?.ville === "string" ? body.ville.trim() : "";
  const contactPhone = typeof body?.contactPhone === "string" ? body.contactPhone.trim() : "";
  const contactEmail = typeof body?.contactEmail === "string" ? body.contactEmail.trim() : "";
  const directeurName = typeof body?.directeurName === "string" ? body.directeurName.trim() : "";
  const directeurPhoneRaw = typeof body?.directeurPhone === "string" ? body.directeurPhone.trim() : "";
  if (!name || !directeurName || !directeurPhoneRaw) {
    return jsonError("Nom de l'école, nom du directeur et téléphone du directeur sont requis.", 400);
  }

  const phone = normalizePhone(directeurPhoneRaw);
  const email = await emailDirecteur(name);

  // Le téléphone du directeur doit être libre (un compte = une personne).
  const conflict = await checkIdentityConflict(phone, null);
  if (conflict) return jsonError(conflict, 409);
  const phoneTaken = await db.user.findUnique({ where: { phone } });
  if (phoneTaken) {
    return jsonError(
      `Le numéro ${phone} appartient déjà au compte de ${phoneTaken.name} (${phoneTaken.email ?? "sans email"}). Deux personnes ne partagent pas de numéro.`,
      409
    );
  }

  const password = generateTempPassword();
  const result = await db.$transaction(async (tx) => {
    const org = await tx.organisation.create({
      data: {
        name,
        type: "SCHOOL",
        neighborhood: ville || null,
        status: "ACTIVE",
        config: JSON.stringify({
          contact: { phone: contactPhone || null, email: contactEmail || null },
        }),
      },
    });
    const directeur = await tx.user.create({
      data: {
        phone,
        name: directeurName,
        email,
        passwordHash: await hashPassword(password),
        role: "MEMBRE",
        isVerified: true,
        mustChangePassword: true,
      },
    });
    await tx.membreOrganisation.create({
      data: { organisationId: org.id, userId: directeur.id, role: "DIRECTEUR", status: "ACTIVE" },
    });
    return { org, directeur };
  });

  const credentials = {
    login: email,
    password,
    message: messageIdentifiants({ name: directeurName, login: email, password, space: `Smart School — ${name}` }),
  };
  await logAction({
    actorId: user.id, actorName: user.name, action: "CREATE_SCHOOL",
    targetUser: directeurName, orgId: result.org.id, orgName: name,
    detail: { login: email, ville },
  });

  return jsonOk(
    {
      ecole: { id: result.org.id, name, slug: orgSlug(name) },
      directeur: { name: directeurName, login: email },
      credentials,
    },
    201
  );
}
