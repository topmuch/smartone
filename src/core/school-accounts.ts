// ─────────────────────────────────────────────────────────────
// CORE — Comptes école : identifiants générés, journal des actions sensibles.
// Règles produit (décisions validées) :
//   - emails de connexion sur le DOMAINE DE LA PLATEFORME uniquement
//     (direction.nom-ecole@domaine, prenom.nom.nom-ecole@…, gardien.…@…) ;
//   - si l'adresse existe déjà → numéro incrémenté (direction.mermoz2@…) ;
//   - mot de passe temporaire : 10 caractères lettres + chiffres, facile à
//     dicter (syllabes prononçables + chiffres), affiché UNE seule fois ;
//   - toute action sensible est journalisée (ActionLog) : qui, quand, quoi.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";

/** Domaine des identifiants école (configurable via env). */
export const SCHOOL_DOMAIN = process.env.SCHOOL_IDENTIFIER_DOMAIN ?? "plateforme.sn";

/** Nombre de jours en corbeille avant purge définitive. */
export const CORBEILLE_JOURS = 30;

/** Caractères sans ambigüité (jamais de 0/O, 1/l/I) pour les mots de passe. */
const CONSONNES = "bcdfgkmnprstvz";
const VOYELLES = "aeiou";
const CHIFFRES = "23456789";

/** Slug « nom-ecole » : accents retirés, minuscules, tirets. */
export function orgSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 40) || "ecole";
}

/** Slug « prenom.nom » à partir d'un nom complet. */
function personSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.{2,}/g, ".")
    .slice(0, 24) || "membre";
}

/**
 * Mot de passe temporaire : 10 caractères — 6 lettres en syllabes prononçables
 * (consonne+voyelle) + 4 chiffres, sans caractères ambigus. Ex : « vosima7423 ».
 */
export function generateTempPassword(): string {
  const lettre = (pool: string) => pool[Math.floor(Math.random() * pool.length)] ?? "a";
  let lettres = "";
  for (let i = 0; i < 3; i++) {
    lettres += lettre(CONSONNES) + lettre(VOYELLES);
  }
  let chiffres = "";
  for (let i = 0; i < 4; i++) {
    chiffres += lettre(CHIFFRES);
  }
  return lettres + chiffres;
}

/** Email unique : suffixe numérique incrémenté si l'adresse est déjà prise. */
export async function uniqueEmail(localBase: string): Promise<string> {
  const base = localBase.toLowerCase();
  for (let i = 0; i < 30; i++) {
    const local = i === 0 ? base : `${base}${i + 1}`;
    const email = `${local}@${SCHOOL_DOMAIN}`;
    const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!taken) return email;
  }
  return `${base}${Date.now().toString(36).slice(-4)}@${SCHOOL_DOMAIN}`;
}

/** Email du directeur : direction.nom-ecole@domaine */
export async function emailDirecteur(orgName: string): Promise<string> {
  return uniqueEmail(`direction.${orgSlug(orgName)}`);
}

/** Email d'un enseignant : prenom.nom.nom-ecole@domaine */
export async function emailEnseignant(personName: string, orgName: string): Promise<string> {
  return uniqueEmail(`${personSlug(personName)}.${orgSlug(orgName)}`);
}

/** Email d'un gardien : gardien.nom.nom-ecole@domaine */
export async function emailGardien(personName: string, orgName: string): Promise<string> {
  return uniqueEmail(`gardien.${personSlug(personName)}.${orgSlug(orgName)}`);
}

/** Journal d'une action sensible (ActionLog) — best-effort, jamais bloquant. */
export async function logAction(input: {
  actorId?: string | null;
  actorName: string;
  action: string;
  targetUser?: string | null;
  orgId?: string | null;
  orgName?: string | null;
  detail?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.actionLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorName: input.actorName,
        action: input.action,
        targetUser: input.targetUser ?? null,
        orgId: input.orgId ?? null,
        orgName: input.orgName ?? null,
        detail: JSON.stringify(input.detail ?? {}),
      },
    });
  } catch (e) {
    console.error("[school-accounts] ActionLog échoué:", e);
  }
}

/** Message de partage des identifiants école (WhatsApp / email, sans Twilio). */
export function messageIdentifiants(opts: {
  name: string;
  login: string;
  password: string;
  space: string;
}): string {
  return [
    `Bonjour ${opts.name}, voici vos identifiants SmartOne (${opts.space}) :`,
    ``,
    `Identifiant de connexion : ${opts.login}`,
    `Mot de passe temporaire : ${opts.password}`,
    ``,
    `Connexion : https://smartone.qrtags.pro/login/ecole`,
    `Ce mot de passe temporaire est à changer dès votre première connexion.`,
    `Il ne sera plus affiché ensuite : conservez-le ou changez-le immédiatement.`,
  ].join("\n");
}
