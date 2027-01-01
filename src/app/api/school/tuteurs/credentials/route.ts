// ─────────────────────────────────────────────────────────────
// SCHOOL — Identifiants de connexion des parents (tuteurs). DIRECTEUR.
// POST { orgId, tuteurId, action: "reset" | "create", email? }
//   → tuteur AVEC compte    : nouveau mot de passe lisible, sessions
//     invalidées, identifiant conservé — SAUF si un email est fourni :
//     l'EMAIL DU PARENT devient le nouvel identifiant (compte à identifiant
//     généré ou changement explicite demandé par le directeur).
//   → tuteur SANS compte    : création du compte PWA — l'email du parent
//     fourni devient son identifiant, sinon identifiant généré
//     prenom.nom@smartone.pro + mot de passe lisible, rattachement PARENT
//     de l'école. Le numéro de téléphone fonctionne aussi à la connexion.
// Les identifiants s'affichent (afficher / masquer) et se partagent par
// WhatsApp (wa.me) ou email (mailto) via la carte d'identifiants.
// Le mot de passe en clair n'est JAMAIS stocké : il n'est connu qu'au moment
// de la génération (création du tuteur ou réinitialisation).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { resolveOrCreateAccount } from "@/core/credentials";
import { MAX_TUTEURS_PAR_NUMERO } from "@/core/school";
import { generateReadablePassword, hashPassword, normalizeEmail } from "@/lib/passwords";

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
  // Email du parent (optionnel) : devient l'identifiant de connexion du compte.
  const emailInput = body?.email && typeof body.email === "string" && body.email.trim() ? body.email : null;
  const email = emailInput ? normalizeEmail(emailInput) : null;
  if (emailInput && !email) return jsonError("Adresse email invalide.", 400);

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
    // Garde-fous identiques à la création de tuteur : max fiches par numéro,
    // rattachement à un compte existant jamais silencieux (confirmReuse).
    const fichesMemeNumero = await db.tuteur.count({ where: { phone: tuteur.phone } });
    if (fichesMemeNumero >= MAX_TUTEURS_PAR_NUMERO) {
      return jsonError(
        `Ce numéro est déjà présent sur ${fichesMemeNumero} fiches tuteur (maximum ${MAX_TUTEURS_PAR_NUMERO}). Deux parents différents doivent avoir des numéros différents — vérifiez la saisie.`,
        400
      );
    }
    const compteNumero = await db.user.findUnique({
      where: { phone: tuteur.phone },
      select: { id: true, name: true, email: true },
    });
    if (compteNumero && body?.confirmReuse !== true) {
      return jsonOk(
        {
          error: `Le numéro ${tuteur.phone} appartient déjà au compte de ${compteNumero.name} (${compteNumero.email ?? "sans identifiant email"}). S'agit-il de la même personne ?`,
          needsConfirmation: { name: compteNumero.name, login: compteNumero.email ?? tuteur.phone },
        },
        409
      );
    }
    const resolution = await resolveOrCreateAccount({
      name: tuteur.name,
      phone: tuteur.phone,
      email,
      isVerifiedOnCreate: true,
      roleOnCreate: "MEMBRE",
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
    select: { id: true, email: true, name: true, phone: true },
  });
  if (!compte?.email) return jsonError("Le compte de ce tuteur n'a pas d'identifiant email de connexion", 400);

  // Email du parent fourni : il devient le nouvel identifiant (changement
  // explicite du directeur — l'ancien identifiant généré est remplacé, ou un
  // email différent est refusé si l'email appartient à un autre compte).
  let login = compte.email;
  if (email && email !== compte.email) {
    const taken = await db.user.findUnique({ where: { email }, select: { id: true, phone: true } });
    if (taken && taken.id !== compte.id) {
      return jsonError(`L'email ${email} est déjà utilisé par le compte du numéro ${taken.phone}.`, 409);
    }
    login = email;
  }

  const password = generateReadablePassword();
  await db.user.update({
    where: { id: compte.id },
    data: { passwordHash: await hashPassword(password), ...(login !== compte.email ? { email: login } : {}) },
  });
  // Sessions existantes invalidées : les anciens identifiants ne servent plus.
  await db.session.deleteMany({ where: { userId: compte.id } });

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true } });

  return jsonOk({
    action,
    tuteur: { id: tuteur.id, name: tuteur.name, phone: tuteur.phone, relation: tuteur.relation },
    eleve: { firstName: tuteur.eleve.firstName, lastName: tuteur.eleve.lastName },
    credentials: { login, password },
    space: `Smart School — ${org?.name ?? ""}`,
  });
}
