import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { ROLES } from "@/lib/constants";

export const SESSION_COOKIE = "smartone_session";
const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  phone: string;
  name: string;
  photo: string | null;
  role: string;
  residenceId: string | null;
  isVerified: boolean;
};

/** Crée une session et pose le cookie httpOnly. */
export async function createSession(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await db.session.create({ data: { token, userId, expiresAt } });
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    expires: expiresAt,
  });
  return token;
}

/** Récupère l'utilisateur connecté (server components + route handlers). */
export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const session = await db.session.findUnique({
      where: { token },
      include: { user: true },
    });
    if (!session) return null;
    if (session.expiresAt < new Date()) {
      await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return null;
    }
    return {
      id: session.user.id,
      phone: session.user.phone,
      name: session.user.name,
      photo: session.user.photo,
      role: session.user.role,
      residenceId: session.user.residenceId,
      isVerified: session.user.isVerified,
    };
  } catch {
    return null;
  }
}

/** Session + rôles autorisés. Retourne null si non autorisé. */
export async function getAuthorizedUser(roles: string[]): Promise<SessionUser | null> {
  const user = await getSessionUser();
  if (!user) return null;
  if (roles.length > 0 && !roles.includes(user.role)) return null;
  return user;
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.session.deleteMany({ where: { token } });
  }
  store.delete(SESSION_COOKIE);
}

/** Page d'accueil selon le rôle. */
export function homeForRole(role: string) {
  switch (role) {
    case ROLES.GUARD:
      return "/guard";
    case ROLES.MANAGER:
      return "/manager";
    case ROLES.SUPERADMIN:
      return "/superadmin";
    default:
      return "/app";
  }
}
