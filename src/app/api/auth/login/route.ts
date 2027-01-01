import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { syncParentAccess } from "@/core/school";
import { resolveUserContexts, homeFromContexts } from "@/core/contexts";
import { normalizeEmail, verifyPassword } from "@/lib/passwords";
import type { User } from "@prisma/client";

/**
 * Connexion par identifiant + mot de passe. Les comptes école / commerce
 * (rôle MEMBRE) se connectent UNIQUEMENT par email + mot de passe (aucun
 * numéro, aucun Twilio) ; les comptes cité (résidents sans email créés par le
 * syndic) conservent le login par numéro.
 * Anti-force brute : 5 échecs maximum par identifiant et par fenêtre de 15
 * minutes — chaque tentative est journalisée (LoginLog).
 * Comptes refusés : bloqués, en corbeille (deletedAt), école suspendue ou
 * supprimée. Routage par contextes produits (cité / école / commerce).
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

// Compteur d'échecs en mémoire (instance unique — suffisant et sans pollution DB).
const failedAttempts = new Map<string, number[]>();

function registerFailure(identifier: string) {
  const now = Date.now();
  const attempts = (failedAttempts.get(identifier) ?? []).filter((t) => now - t < WINDOW_MS);
  attempts.push(now);
  failedAttempts.set(identifier, attempts);
}

function isBlocked(identifier: string): boolean {
  const now = Date.now();
  const attempts = (failedAttempts.get(identifier) ?? []).filter((t) => now - t < WINDOW_MS);
  failedAttempts.set(identifier, attempts);
  return attempts.length >= MAX_ATTEMPTS;
}

/** Journal de connexion (best-effort) : chaque tentative, réussie ou non. */
async function logLogin(input: {
  user?: User | null;
  email: string;
  success: boolean;
  reason: string;
  userAgent: string | null;
}): Promise<void> {
  try {
    let orgId: string | null = null;
    let orgName: string | null = null;
    if (input.user) {
      const membre = await db.membreOrganisation.findFirst({
        where: { userId: input.user.id, organisation: { type: { in: ["SCHOOL", "BUSINESS"] } } },
        select: { organisation: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      });
      orgId = membre?.organisation.id ?? null;
      orgName = membre?.organisation.name ?? null;
    }
    await db.loginLog.create({
      data: {
        userId: input.user?.id ?? null,
        userName: input.user?.name ?? "",
        role: input.user?.role ?? null,
        orgId,
        orgName,
        email: input.email.slice(0, 200),
        success: input.success,
        reason: input.reason,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
      },
    });
  } catch (e) {
    console.error("[auth] LoginLog échoué:", e);
  }
}

/**
 * Résout l'identifiant de connexion : email (contient « @ ») ou numéro de
 * téléphone (comptes cité uniquement). Retourne le compte correspondant ou
 * null, et la clé anti-force brute à retenir pour cet identifiant.
 */
async function resolveIdentifier(raw: string): Promise<{ user: User | null; attemptKey: string; invalid: boolean; byPhone: boolean }> {
  const value = raw.trim();
  if (!value) return { user: null, attemptKey: "", invalid: true, byPhone: false };

  if (value.includes("@")) {
    const email = normalizeEmail(value);
    if (!email) return { user: null, attemptKey: value.toLowerCase(), invalid: true, byPhone: false };
    const user = await db.user.findUnique({ where: { email } });
    return { user, attemptKey: email, invalid: false, byPhone: false };
  }

  const digits = value.replace(/\D/g, "");
  if (digits.length < 8) return { user: null, attemptKey: value, invalid: true, byPhone: true };
  const candidates = new Set<string>();
  if (digits.startsWith("221")) candidates.add(`+${digits}`);
  if (digits.length === 9) candidates.add(`+221${digits}`);
  candidates.add(`+${digits.replace(/^0+/, "")}`);
  let user: User | null = null;
  for (const phone of candidates) {
    user = await db.user.findUnique({ where: { phone } });
    if (user) break;
  }
  return { user, attemptKey: `tel:${digits}`, invalid: false, byPhone: true };
}

export async function POST(request: Request) {
  let body: { email?: string; identifier?: string; password?: string; portal?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const rawIdentifier = body.identifier ?? body.email ?? "";
  const password = typeof body.password === "string" ? body.password : "";
  const userAgent = request.headers.get("user-agent");
  if (!rawIdentifier.trim() || !password) {
    return jsonError("Identifiant ou mot de passe manquant.");
  }

  const { user, attemptKey, invalid, byPhone } = await resolveIdentifier(rawIdentifier);
  if (invalid) {
    return jsonError("Identifiant invalide : entrez votre adresse email et votre mot de passe.");
  }

  if (isBlocked(attemptKey)) {
    await logLogin({ user, email: rawIdentifier, success: false, reason: "RATE_LIMITED", userAgent });
    return jsonError("Trop de tentatives échouées. Réessayez dans 15 minutes.", 429);
  }

  if (!user || !user.passwordHash) {
    registerFailure(attemptKey);
    await logLogin({ user, email: rawIdentifier, success: false, reason: "UNKNOWN", userAgent });
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  // Les comptes école / commerce (MEMBRE) se connectent par email uniquement.
  if (byPhone && user.role === "MEMBRE") {
    registerFailure(attemptKey);
    await logLogin({ user, email: rawIdentifier, success: false, reason: "EMAIL_REQUIRED", userAgent });
    return jsonError("Connectez-vous avec votre adresse email et votre mot de passe (identifiants reçus par WhatsApp ou email).", 403);
  }

  // Compte bloqué par la plateforme (litige, fraude…) : connexion refusée.
  if (user.blocked) {
    await logLogin({ user, email: rawIdentifier, success: false, reason: "BLOCKED", userAgent });
    return jsonError("Compte bloqué par l'administration SmartOne — contactez le support.", 403);
  }

  // Compte en corbeille (supprimé par l'école / l'administration, restaurable).
  if (user.deletedAt) {
    await logLogin({ user, email: rawIdentifier, success: false, reason: "DELETED", userAgent });
    return jsonError("Ce compte a été supprimé. Contactez l'administration de votre école.", 403);
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    registerFailure(attemptKey);
    await logLogin({ user, email: rawIdentifier, success: false, reason: "BAD_PASSWORD", userAgent });
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  failedAttempts.delete(attemptKey);

  // Résidence suspendue : connexion bloquée (staff via residenceId, résidents via logement).
  let residenceId: string | null = user.residenceId ?? null;
  if (!residenceId) {
    const membership = await db.logementMember.findFirst({
      where: { userId: user.id },
      select: { logement: { select: { residenceId: true } } },
    });
    residenceId = membership?.logement.residenceId ?? null;
  }
  if (residenceId) {
    const residence = await db.residence.findUnique({ where: { id: residenceId } });
    if (residence?.status === "SUSPENDED") {
      await logLogin({ user, email: rawIdentifier, success: false, reason: "SCHOOL_SUSPENDED", userAgent });
      return jsonError(
        `La résidence ${residence.name} est actuellement suspendue. Contactez l'administration SmartOne.`,
        403
      );
    }
  }

  // École / commerce suspendu ou supprimé : les comptes de l'école ne
  // peuvent plus se connecter tant qu'ils n'ont aucun autre espace actif.
  const membresOrg = await db.membreOrganisation.findMany({
    where: { userId: user.id },
    select: { organisation: { select: { type: true, status: true, deletedAt: true, name: true } } },
  });
  const orgsActives = membresOrg.filter(
    (m) => m.organisation.status !== "SUSPENDED" && !m.organisation.deletedAt
  );
  if (membresOrg.length > 0 && orgsActives.length === 0) {
    const suspendue = membresOrg.find((m) => m.organisation.status === "SUSPENDED");
    await logLogin({ user, email: rawIdentifier, success: false, reason: "SCHOOL_SUSPENDED", userAgent });
    return jsonError(
      suspendue
        ? `École suspendue, contactez l'administration SmartOne.`
        : `École supprimée, contactez l'administration SmartOne.`,
      403
    );
  }

  // Liaison parent : fiches tuteur créées par le directeur avant le compte du parent
  await syncParentAccess(user.id);

  // Routage contextes étanches : cité (rôle) + écoles/commerces (appartenances).
  const contexts = await resolveUserContexts({
    id: user.id,
    role: user.role,
    residenceId: user.residenceId,
  });
  let next = homeFromContexts(contexts, user.role);

  // ── Entrée dédiée : le compte doit correspondre AU PORTAIL utilisé ──
  // Un compte école qui se connecte depuis /login/commerce (ou l'inverse) est
  // rejeté avec un message indiquant la bonne entrée — la page choisie doit
  // correspondre à l'espace du compte.
  const PORTAL_TYPE: Record<string, string> = { resident: "CITE", ecole: "SCHOOL", commerce: "BUSINESS" };
  const PORTAL_LABEL: Record<string, string> = {
    resident: "Résident (Smart Cité)",
    ecole: "École (Smart School)",
    commerce: "Commerce (Smart Business)",
    admin: "Administrateur",
  };
  const portal = typeof body.portal === "string" ? body.portal : "general";
  const portalType = PORTAL_TYPE[portal];
  let portalOk = true;
  if (portal === "admin") {
    portalOk = user.role === "SUPERADMIN";
  } else if (portalType) {
    portalOk =
      portalType === "CITE"
        ? contexts.some((c) => c.type === "CITE") || user.role === "RESIDENT"
        : contexts.some((c) => c.type === portalType);
  }
  if (!portalOk) {
    const suggestions: string[] = [];
    if (user.role === "SUPERADMIN") suggestions.push("Admin");
    if (contexts.some((c) => c.type === "SCHOOL")) suggestions.push("École");
    if (contexts.some((c) => c.type === "BUSINESS")) suggestions.push("Commerce");
    if (contexts.some((c) => c.type === "CITE") || user.role === "RESIDENT") suggestions.push("Résident");
    await logLogin({ user, email: rawIdentifier, success: false, reason: "PORTAL_MISMATCH", userAgent });
    return jsonError(
      `Ce compte n'a pas accès à l'espace « ${PORTAL_LABEL[portal] ?? portal} ». ` +
        (suggestions.length > 0
          ? `Utilisez l'entrée : ${suggestions.join(", ")}.`
          : "Contactez votre école ou l'administration SmartOne."),
      403
    );
  }

  // Entrée dédiée + UN SEUL espace correspondant → arrivée directe dans SON
  // espace (sans passer par le sélecteur /organisations).
  if (portalType) {
    const match = contexts.filter((c) => c.type === portalType);
    if (match.length === 1 && match[0]) next = match[0].href;
  }

  await createSession(user.id);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  await logLogin({ user, email: rawIdentifier, success: true, reason: "OK", userAgent });

  return jsonOk({
    role: user.role,
    isNew: false,
    mustChangePassword: user.mustChangePassword,
    needsOnboarding: next === "/onboarding",
    contexts: contexts.map((c) => ({ type: c.type, href: c.href, label: c.label })),
    next,
  });
}
