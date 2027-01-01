import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { hashPassword, normalizeEmail, validatePasswordStrength, verifyPassword } from "@/lib/passwords";
import { homeFromContexts, resolveUserContexts } from "@/core/contexts";

/**
 * POST /api/auth/password — définir ou modifier son email et son mot de passe.
 * Nécessite une session active.
 * Si un mot de passe existe déjà, l'ancien est obligatoire pour le changer.
 */
export async function POST(request: Request) {
  // Exemptée du blocage mustChangePassword : c'est la route qui le lève.
  const { user, error } = await requireApiUser([], { allowPasswordChange: true });
  if (error) return error;

  let body: { email?: string; currentPassword?: string; newPassword?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const account = await db.user.findUnique({ where: { id: user.id } });
  if (!account) return jsonError("Compte introuvable.", 404);

  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const strengthError = validatePasswordStrength(newPassword);
  if (strengthError) return jsonError(strengthError);

  if (account.passwordHash) {
    const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
    const ok = await verifyPassword(currentPassword, account.passwordHash);
    if (!ok) return jsonError("Mot de passe actuel incorrect.", 403);
  }

  const data: { passwordHash: string; email?: string; mustChangePassword?: boolean } = {
    passwordHash: await hashPassword(newPassword),
    // Le changement (initial du mot de passe temporaire ou postérieur) lève
    // le drapeau : l'utilisateur retrouve un accès complet.
    mustChangePassword: false,
  };

  if (body.email !== undefined) {
    const email = normalizeEmail(body.email);
    if (!email) return jsonError("Adresse email invalide.");
    const existing = await db.user.findUnique({ where: { email } });
    if (existing && existing.id !== user.id) {
      return jsonError("Cette adresse email est déjà utilisée par un autre compte.");
    }
    data.email = email;
  } else if (!account.email) {
    return jsonError("Renseignez une adresse email pour activer la connexion par email.");
  }

  await db.user.update({ where: { id: user.id }, data });

  // Destination après changement : arrivée DIRECTE dans l'espace de la
  // personne (1 seul espace → son accueil, sans passer par « Mes
  // organisations »). Plusieurs espaces → sélecteur /organisations.
  const contexts = await resolveUserContexts({
    id: account.id,
    role: account.role,
    residenceId: account.residenceId,
  });
  const next = homeFromContexts(contexts, account.role);

  return jsonOk({ ok: true, email: data.email ?? account.email, next });
}
