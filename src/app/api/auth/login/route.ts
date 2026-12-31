import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { createSession } from "@/lib/auth";
import { syncParentAccess } from "@/core/school";
import { resolveUserContexts, homeFromContexts } from "@/core/contexts";
import { normalizeEmail, verifyPassword } from "@/lib/passwords";
import type { User } from "@prisma/client";

/**
 * Connexion par identifiant + mot de passe : l'identifiant est UN EMAIL **ou**
 * LE NUMÉRO DE TÉLÉPHONE du compte (unique et toujours présent — indispensable
 * pour les parents/enseignants/gardiens sans email, notamment les identifiants
 * générés prénom.nom@smartone.pro que la personne n'utilisera jamais).
 * Contient « @ » → recherche par email ; sinon → numéro, normalisé en E.164
 * (22177…, +22177…, 77…, 00221…). bcryptjs : comparaison du hash — aucun mot
 * de passe en clair stocké.
 * Anti-force brute : 10 échecs maximum par identifiant et par fenêtre de 15 minutes.
 * Routage par contextes produits (cité / école / commerce) — jamais par rôle global seul.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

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

/**
 * Résout l'identifiant de connexion : email (contient « @ ») ou numéro de
 * téléphone normalisé en E.164. Retourne le compte correspondant ou null, et
 * la clé anti-force brute à retenir pour cet identifiant.
 */
async function resolveIdentifier(raw: string): Promise<{ user: User | null; attemptKey: string; invalid: boolean }> {
  const value = raw.trim();
  if (!value) return { user: null, attemptKey: "", invalid: true };

  if (value.includes("@")) {
    const email = normalizeEmail(value);
    if (!email) return { user: null, attemptKey: value.toLowerCase(), invalid: true };
    const user = await db.user.findUnique({ where: { email } });
    return { user, attemptKey: email, invalid: false };
  }

  const digits = value.replace(/\D/g, "");
  if (digits.length < 8) return { user: null, attemptKey: value, invalid: true };
  const candidates = new Set<string>();
  if (digits.startsWith("221")) candidates.add(`+${digits}`);
  if (digits.length === 9) candidates.add(`+221${digits}`);
  candidates.add(`+${digits.replace(/^0+/, "")}`);
  let user: User | null = null;
  for (const phone of candidates) {
    user = await db.user.findUnique({ where: { phone } });
    if (user) break;
  }
  return { user, attemptKey: `tel:${digits}`, invalid: false };
}

export async function POST(request: Request) {
  let body: { email?: string; identifier?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const rawIdentifier = body.identifier ?? body.email ?? "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!rawIdentifier.trim() || !password) {
    return jsonError("Identifiant ou mot de passe manquant.");
  }

  const { user, attemptKey, invalid } = await resolveIdentifier(rawIdentifier);
  if (invalid) {
    return jsonError("Identifiant invalide : entrez un email ou un numéro de téléphone.");
  }

  if (isBlocked(attemptKey)) {
    return jsonError("Trop de tentatives échouées. Réessayez dans 15 minutes.", 429);
  }

  if (!user || !user.passwordHash) {
    registerFailure(attemptKey);
    return jsonError("Identifiant ou mot de passe incorrect.", 401);
  }

  // Compte bloqué par la plateforme (litige, fraude…) : connexion refusée.
  if (user.blocked) {
    return jsonError("Compte bloqué par l'administration SmartOne — contactez le support.", 403);
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    registerFailure(attemptKey);
    return jsonError("Identifiant ou mot de passe incorrect.", 401);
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
