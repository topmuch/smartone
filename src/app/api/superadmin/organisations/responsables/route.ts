// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Gestion des identifiants des responsables d'une
// organisation (Smart School / Smart Business).
// POST { orgId, userId, action } :
//   - "regenerate" : NOUVEAUX identifiants (identifiant email régénéré si
//     compte à identifiant généré + nouveau mot de passe) — partagés de
//     suite par WhatsApp / email / copie ;
//   - "reset"      : nouveau mot de passe, identifiant de connexion conservé ;
//   - "remove"     : suppression de l'accès (membre désactivé). Si le compte
//     n'a été créé que pour cette organisation (identifiant généré
//     @smart-one.pro (ou domaine historique), aucun autre rattachement actif), le compte est
//     entièrement supprimé : les identifiants n'existent plus du tout.
// POST { orgId, action: "add", name, phone, email?, role } :
//   - "add"        : ajoute un responsable à une organisation existante
//     (identifiants générés si nouveau compte, conservés si compte existant)
//     — permet de restaurer l'accès après une suppression.
// Le mot de passe en clair n'est JAMAIS stocké : il n'est connu qu'au
// moment de la génération (création, ajout, régénération, réinitialisation).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { checkIdentityConflict, resolveOrCreateAccount, isPlatformIdentifier } from "@/core/credentials";
import { generateUniqueIdentifier } from "@/core/credentials";
import { uniqueEmail, concatSlug } from "@/core/school-accounts";
import { generateReadablePassword, hashPassword } from "@/lib/passwords";

const ROLES_PAR_TYPE: Record<string, string[]> = {
  SCHOOL: ["DIRECTEUR", "ENSEIGNANT", "GARDIEN"],
  BUSINESS: ["PATRON", "MANAGER"],
};

function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 9 && digits.startsWith("7")) return `+221${digits}`;
  return digits;
}

/** Supprime proprement un compte plateforme (nettoyage transactionnel des rattachements). */
async function deletePlatformAccount(userId: string): Promise<boolean> {
  try {
    await db.$transaction(async (tx) => {
      await tx.session.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.logementMember.deleteMany({ where: { userId } });
      await tx.membreOrganisation.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });
    });
    return true;
  } catch {
    // Une autre table référence ce compte (scans, reports…) : le compte est
    // conservé, l'accès à l'organisation reste retiré.
    return false;
  }
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const { orgId, userId, action } = body ?? {};
  if (!orgId || !action) return jsonError("orgId et action requis", 400);
  if (!["add", "regenerate", "reset", "remove"].includes(action)) return jsonError("action invalide", 400);

  const org = await db.organisation.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, type: true, status: true },
  });
  if (!org) return jsonError("Organisation introuvable", 404);
  const space = org.type === "SCHOOL" ? `Smart School — ${org.name}` : `Smart Business — ${org.name}`;

  // ── Ajouter un responsable à une organisation existante ──
  if (action === "add") {
    const roles = ROLES_PAR_TYPE[org.type] ?? [];
    if (!body?.role || !roles.includes(body.role)) {
      return jsonError(`Rôle requis : ${roles.join(", ")}`, 400);
    }
    if (!body?.name?.trim()) return jsonError("Nom requis", 400);
    if (!body?.phone || !/^\+?\d{8,15}$/.test(String(body.phone).replace(/[\s.-]/g, ""))) {
      return jsonError("Numéro de téléphone invalide", 400);
    }
    const phone = normalizePhone(String(body.phone));
    const emailInput = body.email ? String(body.email).trim().toLowerCase() : null;
    if (body.email && !emailInput) return jsonError("Adresse email invalide", 400);
    // Règle globale des identifiants (rôle de TITULAIRE) : l'identifiant est
    // construit à partir du nom de l'ENTITÉ, pas de la personne —
    //   école → ecole…@smart-one.pro, commerce/syndicat → nom@smart-one.pro.
    // Les autres rôles (enseignant, gardien, manager) suivent la règle
    // « employés » : nom de la personne.
    const email =
      emailInput ??
      (body.role === "DIRECTEUR" || body.role === "PATRON"
        ? await uniqueEmail(org.type === "SCHOOL" ? `ecole${concatSlug(org.name)}`.replace(/^ecoleecole/, "ecole") : concatSlug(org.name))
        : await generateUniqueIdentifier(String(body.name).trim()));
    const conflict = await checkIdentityConflict(phone, emailInput);
    if (conflict) return jsonError(conflict, 409);
    const resolution = await resolveOrCreateAccount({
      name: String(body.name).trim(),
      phone,
      email,
      roleOnCreate: "MEMBRE",
    });
    if (!resolution.ok) return jsonError(resolution.message, resolution.status);
    await db.membreOrganisation.upsert({
      where: { organisationId_userId: { organisationId: org.id, userId: resolution.user.id } },
      create: { organisationId: org.id, userId: resolution.user.id, role: body.role, status: "ACTIVE" },
      update: { role: body.role, status: "ACTIVE" },
    });
    return jsonOk({
      action,
      existing: !resolution.created,
      credentials: resolution.credentials,
      space,
    });
  }

  if (!userId) return jsonError("userId requis pour cette action", 400);
  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, phone: true, role: true, residenceId: true },
  });
  if (!target) return jsonError("Compte introuvable", 404);
  if (target.role === "SUPERADMIN") return jsonError("Impossible de modifier un compte SUPERADMIN", 403);

  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId } },
    include: { organisation: { select: { id: true, name: true, type: true, status: true } } },
  });
  if (!membre) return jsonError("Cette personne n'est pas membre de cette organisation", 404);

  // ── Régénérer les identifiants (identifiant + mot de passe) ──
  if (action === "regenerate") {
    const isGeneratedEmail = isPlatformIdentifier(target.email);
    if (!isGeneratedEmail) {
      return jsonError(
        `Le compte de ${target.name} utilise un email personnel (${target.email}). Utilisez « Réinitialiser le mot de passe » : l'identifiant de connexion reste alors inchangé.`,
        400
      );
    }
    const login = await generateUniqueIdentifier(target.name);
    const password = generateReadablePassword();
    await db.user.update({
      where: { id: target.id },
      data: { email: login, passwordHash: await hashPassword(password) },
    });
    await db.session.deleteMany({ where: { userId: target.id } });
    return jsonOk({ action, credentials: { login, password }, space });
  }

  // ── Réinitialiser le mot de passe (identifiant conservé) ──
  if (action === "reset") {
    if (!target.email) return jsonError("Ce compte n'a pas d'identifiant email de connexion", 400);
    const password = generateReadablePassword();
    await db.user.update({
      where: { id: target.id },
      data: { passwordHash: await hashPassword(password) },
    });
    await db.session.deleteMany({ where: { userId: target.id } });
    return jsonOk({ action, credentials: { login: target.email, password }, space });
  }

  // ── Supprimer les identifiants / l'accès ──
  if (membre.organisation.status === "ACTIVE") {
    await db.membreOrganisation.update({
      where: { id: membre.id },
      data: { status: "SUSPENDED" },
    });
  }
  // Compte supprimable : créé par la plateforme (identifiant généré), aucun
  // autre rattachement actif, aucun logement, rôle cité basique.
  const autresMembres = await db.membreOrganisation.count({
    where: { userId, status: "ACTIVE", organisationId: { not: orgId } },
  });
  const logements = await db.logementMember.count({ where: { userId } });
  const deletable =
    isPlatformIdentifier(target.email) &&
    target.role === "RESIDENT" &&
    !target.residenceId &&
    autresMembres === 0 &&
    logements === 0;

  if (deletable) {
    const deleted = await deletePlatformAccount(target.id);
    return jsonOk({ action, removed: true, accountDeleted: deleted, space });
  }
  return jsonOk({
    action,
    removed: true,
    accountDeleted: false,
    reason: "Le compte est utilisé ailleurs (autre organisation, logement ou email personnel) : seul l'accès à cette organisation a été retiré.",
    space,
  });
}
