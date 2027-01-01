import { NextResponse } from "next/server";
import { getAuthorizedUser, type SessionUser } from "@/lib/auth";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function jsonOk<T extends object>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

/** Vérifie la session + rôles pour une route API. Retourne l'utilisateur ou une réponse 401/403.
 *  mustChangePassword (mot de passe temporaire) : TOUTES les API sont bloquées
 *  403 code CHANGE_PASSWORD_REQUIRED, sauf celles d'authentification qui
 *  passent allowPasswordChange (changement du mot de passe, /api/me, logout). */
export async function requireApiUser(
  roles: string[],
  opts?: { allowPasswordChange?: boolean }
): Promise<{ user: SessionUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getAuthorizedUser(roles);
  if (!user) {
    return { user: null, error: jsonError("Non authentifié ou accès refusé", 401) };
  }
  if (user.mustChangePassword && !opts?.allowPasswordChange) {
    return {
      user: null,
      error: NextResponse.json(
        {
          error: "Vous devez définir votre nouveau mot de passe avant de continuer.",
          code: "CHANGE_PASSWORD_REQUIRED",
        },
        { status: 403 }
      ),
    };
  }
  return { user, error: null };
}
