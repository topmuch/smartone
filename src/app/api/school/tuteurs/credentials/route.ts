// ─────────────────────────────────────────────────────────────
// SCHOOL — Identifiants de connexion des parents (tuteurs). DIRECTEUR.
// POST { orgId, tuteurId, action: "reset" | "create" }
//   → tuteur AVEC compte    : nouveau mot de passe lisible, sessions
//     invalidées, identifiant conservé.
//   → tuteur SANS compte    : création du compte PWA (identifiant
//     prenom.nom@smartone.pro + mot de passe lisible), rattachement
//     PARENT de l'école. Les tuteurs créés avant cette fonctionnalité
//     obtiennent ainsi leurs identifiants, affichés prêts à partager.
// Les identifiants s'affichent (afficher / masquer) et se partagent par
// WhatsApp (wa.me) ou email (mailto) via la carte d'identifiants.
// Le mot de passe en clair n'est JAMAIS stocké : il n'est connu qu'au moment
// de la génération (création du tuteur ou réinitialisation).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { resolveOrCreateAccount } from "@/core/credentials";
import { generateReadablePassword, hashPassword } from "@/lib/passwords";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const tuteurId = typeof body?.tuteurId === "string" ? body.tuteurId : null;
  const action = typeof body?.action === "string" ? body.action : "reset";
  if (!orgId || !tuteurId) return jsonError("orgId et tuteurId requis", 400);
  if (action !== "reset" && action !== "create") {
    return jsonError("action invalide : « create » ou « reset » attendu", 400);
  }

  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const tuteur = await db.tuteur.findUnique({
    where: { id: tuteurId },
    include: {
      eleve: { select: { firstName: true, lastName: true, organisationId: true } },
    },
  });
  if (!tuteur || tuteur.eleve.organisationId !== orgId) return jsonError("Tuteur introuvable", 404);

  // ── Tuteur sans compte PWA : création du compte + rattachement ──
  if (!tuteur.userId) {
    const resolution = await resolveOrCreateAccount({
      name: tuteur.name,
      phone: tuteur.phone,
      isVerifiedOnCreate: true,
    });
    if (!resolution.ok) return jsonError(resolution.message, resolution.status);

    await db.membreOrganisation
      .upsert({
        where: { organisationId_userId: { organisationId: orgId, userId: resolution.user.id } },
        create: { organisationId: orgId, userId: resolution.user.id, role: "PARENT" },
        update: { status: "ACTIVE" },
      })
      .catch(() => undefined);
    await db.tuteur.update({ where: { id: tuteur.id }, data: { userId: resolution.user.id } });

    const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true } });
    return jsonOk({
      action: "create",
      tuteur: { id: tuteur.id, name: tuteur.name, phone: tuteur.phone, relation: tuteur.relation },
      eleve: { firstName: tuteur.eleve.firstName, lastName: tuteur.eleve.lastName },
      // credentials null = le compte existait déjà (numéro/email connu) et son
      // mot de passe est conservé : proposer une réinitialisation pour partager.
      credentials: resolution.credentials,
      compteExistant: resolution.credentials === null,
      space: `Smart School — ${org?.name ?? ""}`,
    });
  }

  // ── Tuteur avec compte : réinitialisation du mot de passe ──
  if (action === "create") {
    return jsonError("Ce tuteur a déjà un compte PWA : utilisez action « reset » pour régénérer le mot de passe", 409);
  }
  const compte = await db.user.findUnique({
    where: { id: tuteur.userId },
    select: { id: true, email: true, name: true },
  });
  if (!compte?.email) return jsonError("Le compte de ce tuteur n'a pas d'identifiant email de connexion", 400);

  const password = generateReadablePassword();
  await db.user.update({
    where: { id: compte.id },
    data: { passwordHash: await hashPassword(password) },
  });
  // Sessions existantes invalidées : les anciens identifiants ne servent plus.
  await db.session.deleteMany({ where: { userId: compte.id } });

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true } });

  return jsonOk({
    action,
    tuteur: { id: tuteur.id, name: tuteur.name, phone: tuteur.phone, relation: tuteur.relation },
    eleve: { firstName: tuteur.eleve.firstName, lastName: tuteur.eleve.lastName },
    credentials: { login: compte.email, password },
    space: `Smart School — ${org?.name ?? ""}`,
  });
}
