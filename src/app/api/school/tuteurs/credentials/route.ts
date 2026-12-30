// ─────────────────────────────────────────────────────────────
// SCHOOL — Identifiants de connexion des parents (tuteurs). DIRECTEUR.
// POST { orgId, tuteurId, action: "reset" } → nouveau mot de passe lisible,
//      identifiant de connexion conservé, sessions invalidées. Les nouveaux
//      identifiants s'affichent (afficher / masquer) et se partagent par
//      WhatsApp (wa.me) ou email (mailto) via la carte d'identifiants.
// Le mot de passe en clair n'est JAMAIS stocké : il n'est connu qu'au moment
// de la génération (création du tuteur ou réinitialisation).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { generateReadablePassword, hashPassword } from "@/lib/passwords";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const tuteurId = typeof body?.tuteurId === "string" ? body.tuteurId : null;
  const action = typeof body?.action === "string" ? body.action : "reset";
  if (!orgId || !tuteurId) return jsonError("orgId et tuteurId requis", 400);
  if (action !== "reset") return jsonError("action invalide : « reset » attendu", 400);

  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const tuteur = await db.tuteur.findUnique({
    where: { id: tuteurId },
    include: {
      eleve: { select: { firstName: true, lastName: true, organisationId: true } },
    },
  });
  if (!tuteur || tuteur.eleve.organisationId !== orgId) return jsonError("Tuteur introuvable", 404);
  if (!tuteur.userId) {
    return jsonError("Ce tuteur n'a pas de compte PWA rattaché : recréez le tuteur pour générer des identifiants.", 400);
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
