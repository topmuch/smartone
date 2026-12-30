import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { syncParentAccess } from "@/core/school";
import { resolveUserContexts, homeFromContexts } from "@/core/contexts";
import { normalizeEmail, verifyPassword } from "@/lib/passwords";

/**
 * Connexion par email + mot de passe (unique mode de connexion de la plateforme).
 * bcryptjs : comparaison du hash — aucun mot de passe en clair stocké.
 * Anti-force brute : 10 échecs maximum par email et par fenêtre de 15 minutes.
 * Routage par contextes produits (cité / école / commerce) — jamais par rôle global seul.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

// Compteur d'échecs en mémoire (instance unique — suffisant et sans pollution DB).
const failedAttempts = new Map<string, number[]>();

function registerFailure(email: string) {
  const now = Date.now();
  const attempts = (failedAttempts.get(email) ?? []).filter((t) => now - t < WINDOW_MS);
  attempts.push(now);
  failedAttempts.set(email, attempts);
}

function isBlocked(email: string): boolean {
  const now = Date.now();
  const attempts = (failedAttempts.get(email) ?? []).filter((t) => now - t < WINDOW_MS);
  failedAttempts.set(email, attempts);
  return attempts.length >= MAX_ATTEMPTS;
}

export async function POST(request: Request) {
  let body: { email?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const email = normalizeEmail(body.email ?? "");
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    return jsonError("Email ou mot de passe manquant.");
  }

  if (isBlocked(email)) {
    return jsonError("Trop de tentatives échouées. Réessayez dans 15 minutes.", 429);
  }

  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.passwordHash) {
    registerFailure(email);
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  // Compte bloqué par la plateforme (litige, fraude…) : connexion refusée.
  if (user.blocked) {
    return jsonError("Compte bloqué par l'administration SmartOne — contactez le support.", 403);
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    registerFailure(email);
    return jsonError("Email ou mot de passe incorrect.", 401);
  }

  failedAttempts.delete(email);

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
      return jsonError(
        `La résidence ${residence.name} est actuellement suspendue. Contactez l'administration SmartOne.`,
        403
      );
    }
  }

  await createSession(user.id);

  // Liaison parent : fiches tuteur créées par le directeur avant le compte du parent
  await syncParentAccess(user.id);

  // Routage contextes étanches : cité (rôle) + écoles/commerces (appartenances).
  const contexts = await resolveUserContexts({
    id: user.id,
    role: user.role,
    residenceId: user.residenceId,
  });
  const next = homeFromContexts(contexts, user.role);

  return jsonOk({
    role: user.role,
    isNew: false,
    needsOnboarding: next === "/onboarding",
    contexts: contexts.map((c) => ({ type: c.type, href: c.href, label: c.label })),
    next,
  });
}
