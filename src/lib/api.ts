import { NextResponse } from "next/server";
import { getAuthorizedUser, type SessionUser } from "@/lib/auth";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function jsonOk<T extends object>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

/** Vérifie la session + rôles pour une route API. Retourne l'utilisateur ou une réponse 401/403. */
export async function requireApiUser(
  roles: string[]
): Promise<{ user: SessionUser; error: null } | { user: null; error: NextResponse }> {
  const user = await getAuthorizedUser(roles);
  if (!user) {
    return { user: null, error: jsonError("Non authentifié ou accès refusé", 401) };
  }
  return { user, error: null };
}
