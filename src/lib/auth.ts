import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { db } from "@/lib/db";

export const SESSION_COOKIE = "smartone_session";
export const IMPERSONATOR_COOKIE = "smartone_impersonator";
const SESSION_DAYS = 30;
const IMPERSONATION_DAYS = 1;

export type SessionUser = {
  id: string;
  phone: string;
  name: string;
  photo: string | null;
  role: string;
  residenceId: string | null;
  isVerified: boolean;
  mustChangePassword?: boolean;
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
    // Compte bloqué ou en corbeille (suspendu / supprimé) : la session devient
    // invalide immédiatement, comme si l'utilisateur était déconnecté.
    if (session.user.blocked || session.user.deletedAt) {
      await db.session.deleteMany({ where: { userId: session.user.id } }).catch(() => undefined);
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
      mustChangePassword: session.user.mustChangePassword,
    };
  } catch {
    return null;
  }
}

/** Session + rôles autorisés. Retourne null si non autorisé. */
export async function getAuthorizedUser(roles: string[]): Promise<SessionUser | null> {
  const user = await getSessionUser();
  if (!user) return null;
  if (roles.length > 0 && !roles.includes(user.role)) {
    // MEMBRE = compte créé hors Smart Cité (parent école, employé commerce…)
    // qui a rejoint une résidence : il passe partout où RESIDENT est requis
    // (app résident /api/app/*) — l'accès effectif aux données d'un logement
    // reste vérifié par chaque route via LogementMember.
    if (!(roles.includes("RESIDENT") && user.role === "MEMBRE")) return null;
  }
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

// ── IMPERSONATION (dépannage sans le mot de passe du client) ──────────────
// Le superadmin « entre » dans l'espace d'un client : sa session admin est
// gardée au chaud dans un cookie séparé, la session active devient celle du
// responsable de l'organisation. Un bandeau flottant permet de sortir.

/** Session admin actuelle = token du cookie impersonateur (si présent). */
export async function getImpersonatorToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(IMPERSONATOR_COOKIE)?.value ?? null;
}

/** Ouvre l'impersonation : crée une session pour l'utilisateur cible (cookie
 *  actif), garde la session admin dans le cookie dédié (1 jour max). La
 *  session admin reste vivante en base — c'est elle qu'on restaure à la sortie. */
export async function startImpersonation(adminToken: string, targetUserId: string) {
  const expiresAt = new Date(Date.now() + IMPERSONATION_DAYS * 24 * 60 * 60 * 1000);
  const targetToken = randomBytes(32).toString("hex");
  await db.session.create({ data: { token: targetToken, userId: targetUserId, expiresAt } });
  const store = await cookies();
  store.set(IMPERSONATOR_COOKIE, adminToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    expires: expiresAt,
  });
  store.set(SESSION_COOKIE, targetToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    expires: expiresAt,
  });
}

/** Termine l'impersonation : détruit la session cible, restaure la session admin. */
export async function stopImpersonation() {
  const store = await cookies();
  const adminToken = store.get(IMPERSONATOR_COOKIE)?.value;
  await destroySession();
  if (adminToken) {
    const adminSession = await db.session.findUnique({ where: { token: adminToken } });
    if (adminSession) {
      store.set(SESSION_COOKIE, adminToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: false,
        path: "/",
        expires: adminSession.expiresAt,
      });
    }
  }
  store.delete(IMPERSONATOR_COOKIE);
}

// NOTE — Routage post-connexion : homeForRole() (rôle global uniquement) a été
// remplacé par resolveUserContexts()/homeFromContexts() (src/core/contexts.ts) :
// un compte peut cumuler plusieurs espaces produits (cité + école + commerce),
// la destination se calcule depuis ses contextes réels, jamais depuis le rôle seul.
