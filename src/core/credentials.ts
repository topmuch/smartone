// ─────────────────────────────────────────────────────────────
// CORE — Identifiants de connexion (email + mot de passe).
// Plateforme multi-produits : un compte = une personne, identifiée par son
// email (identifiant de connexion) + son numéro (contact WhatsApp).
// Le même compte peut être membre de plusieurs organisations (école,
// commerce, résidence) : chaque produit vérifie ses propres droits via
// MembreOrganisation / LogementMember, jamais via le rôle global.
//
// Règles d'identité (contextes étanches) :
//   - le numéro ET l'email pointent vers deux comptes différents → refus
//     explicite (jamais de fusion silencieuse) ;
//   - un seul des deux correspond → le compte existant est réutilisé et
//     complété (l'identifiant manquant est généré si besoin) ;
//   - aucun ne correspond → création, avec identifiant généré
//     nom@smart-one.pro (règle globale : @smart-one.pro, nom concaténé)
//     si aucun email fourni ;
//   - mot de passe : généré lisible (partageable par WhatsApp), retourné
//     UNE SEULE fois à l'appelant pour être transmis à la personne.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { generateReadablePassword, hashPassword } from "@/lib/passwords";
import type { User } from "@prisma/client";

/** Domaine UNIQUE des identifiants générés par la plateforme : @smart-one.pro.
 *  Règle globale (tous modules) : écoles, commerces, syndicats, parents,
 *  employés et résidents — identifiant construit à partir du nom, sans
 *  séparateur, sur ce seul domaine. */
export const IDENTIFIER_DOMAIN = "smart-one.pro";

/** Domaines historiques : les comptes créés avant la règle unique restent
 *  reconnaissables comme « identifiants plateforme » (régénération, suppression). */
export const LEGACY_IDENTIFIER_DOMAINS = ["smartone.pro", "plateforme.sn"];

/** Un identifiant a-t-il été généré par la plateforme (vs email personnel) ? */
export function isPlatformIdentifier(email: string | null | undefined): boolean {
  if (!email) return false;
  const lower = email.toLowerCase();
  return (
    lower.endsWith(`@${IDENTIFIER_DOMAIN}`) ||
    LEGACY_IDENTIFIER_DOMAINS.some((d) => lower.endsWith(`@${d}`))
  );
}

/** Slug concaténé SANS séparateur : « Fatou Niang » → « fatouniang »,
 *  « École Dieuppeul » → « ecoledieuppeul », « Amina Boutique » → « aminaboutique ». */
function nameSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 40);
  return slug || "membre";
}

/** Identifiant email unique généré à partir du nom : nomduparent@smart-one.pro */
export async function generateUniqueIdentifier(name: string): Promise<string> {
  const base = nameSlug(name);
  for (let i = 0; i < 30; i++) {
    const local = i === 0 ? base : `${base}${i + 1}`;
    const email = `${local}@${IDENTIFIER_DOMAIN}`;
    const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!taken) return email;
  }
  // Collision improbable (30 essais) : suffixe horodaté.
  return `${base}${Date.now().toString(36).slice(-4)}@${IDENTIFIER_DOMAIN}`;
}

export type GeneratedCredentials = {
  /** Identifiant de connexion (email). */
  login: string;
  /** Mot de passe en clair — affiché UNE fois, jamais stocké en clair. */
  password: string;
};

export type AccountResolution =
  | { ok: true; user: User; credentials: GeneratedCredentials | null; created: boolean }
  | { ok: false; status: number; message: string };

/**
 * Contrôle SANS écriture des règles d'identité (numéro ↔ email).
 * Retourne un message d'erreur explicite, ou null si la combinaison est cohérente.
 * Utilisé en pré-validation avant toute création (une org avec plusieurs
 * responsables ne doit jamais être créée à moitié).
 */
export async function checkIdentityConflict(
  phone: string,
  email?: string | null
): Promise<string | null> {
  const normalizedEmail = email?.trim().toLowerCase() || null;
  const byPhone = await db.user.findUnique({ where: { phone } });
  const byEmail = normalizedEmail ? await db.user.findUnique({ where: { email: normalizedEmail } }) : null;

  // Deux comptes différents : refus explicite, aucune fusion silencieuse.
  if (byPhone && byEmail && byPhone.id !== byEmail.id) {
    return (
      `Conflit d'identité : le numéro ${phone} appartient au compte ${byPhone.email ?? byPhone.phone}` +
      ` et l'email ${normalizedEmail} appartient au compte ${byEmail.phone}. Utilisez l'un des deux comptes existants ou corrigez les identifiants.`
    );
  }
  // Email existant sur un autre numéro : le téléphone étant unique, refus.
  if (!byPhone && byEmail && byEmail.phone !== phone) {
    return `L'email ${normalizedEmail} est déjà utilisé par le compte du numéro ${byEmail.phone}.`;
  }
  // Numéro appartenant à un compte déjà doté d'un email différent : refus —
  // on ne change JAMAIS l'identifiant d'un compte existant silencieusement.
  if (byPhone && !byEmail && normalizedEmail && byPhone.email && byPhone.email !== normalizedEmail) {
    return (
      `Le numéro ${phone} appartient déjà au compte ${byPhone.email}. ` +
      `Utilisez cet identifiant (laissez l'email vide) ou renseignez le numéro rattaché à ${normalizedEmail}.`
    );
  }
  return null;
}

/**
 * Résout l'identité d'une personne (numéro + email facultatif) et garantit
 * qu'elle dispose d'identifiants de connexion email + mot de passe.
 *
 * `credentials` est non-null uniquement quand un mot de passe vient d'être
 * généré (nouveau compte, ou compte existant sans mot de passe) : l'appelant
 * doit alors le présenter pour être partagé par WhatsApp / email / copie.
 * Un compte existant qui a déjà un mot de passe le conserve (credentials = null).
 */
export async function resolveOrCreateAccount(input: {
  name: string;
  /** Numéro normalisé E.164 (déjà passé par normalizePhone). */
  phone: string;
  /** Email souhaité (déjà normalisé), sinon identifiant généré. */
  email?: string | null;
  /** Rôle global à la création (défaut RESIDENT) — jamais modifié sur un compte existant. */
  roleOnCreate?: string;
  /** isVerified à la création (défaut true). Jamais modifié sur un compte existant. */
  isVerifiedOnCreate?: boolean;
  /** Mettre à jour le nom du compte existant avec celui saisi (défaut false). */
  updateName?: boolean;
}): Promise<AccountResolution> {
  const { name, phone } = input;
  const email = input.email?.trim().toLowerCase() || null;

  const conflict = await checkIdentityConflict(phone, email);
  if (conflict) {
    return { ok: false, status: 409, message: conflict };
  }

  const byPhone = await db.user.findUnique({ where: { phone } });
  const byEmail = email ? await db.user.findUnique({ where: { email } }) : null;
  const account = byPhone ?? byEmail;

  // ── Création ──
  if (!account) {
    const login = email ?? (await generateUniqueIdentifier(name));
    const password = generateReadablePassword();
    const user = await db.user.create({
      data: {
        phone,
        name,
        email: login,
        passwordHash: await hashPassword(password),
        role: input.roleOnCreate ?? "RESIDENT",
        isVerified: input.isVerifiedOnCreate ?? true,
      },
    });
    return { ok: true, user, credentials: { login, password }, created: true };
  }

  // ── Compte existant : on le complète (email / mot de passe) sans jamais écraser un mot de passe existant.
  const patch: { email?: string; passwordHash?: string; name?: string } = {};
  if (!account.email) {
    patch.email = email ?? (await generateUniqueIdentifier(input.updateName ? name : account.name));
  }
  if (input.updateName && name && name !== account.name) {
    patch.name = name;
  }
  let credentials: GeneratedCredentials | null = null;
  if (!account.passwordHash) {
    const password = generateReadablePassword();
    patch.passwordHash = await hashPassword(password);
    credentials = { login: patch.email ?? account.email!, password };
  }
  const user =
    Object.keys(patch).length > 0
      ? await db.user.update({ where: { id: account.id }, data: patch })
      : account;
  if (!credentials && user.email) {
    credentials = null; // mot de passe existant conservé
  }
  return { ok: true, user, credentials, created: false };
}

/** Message WhatsApp / email de partage des identifiants. */
export function credentialsMessage(opts: {
  name: string;
  login: string;
  password: string;
  /** Espace concerné : "Smart School — École Al Azhar", "résidence Les Almadies"... */
  space: string;
  /** Lien de connexion affiché dans le message. */
  url?: string;
  /** Numéro du compte : la connexion accepte aussi le téléphone. */
  phone?: string | null;
}): string {
  return [
    `Bonjour ${opts.name}, voici vos identifiants SmartOne (${opts.space}) :`,
    ``,
    `Identifiant : ${opts.login}${opts.phone ? ` (ou votre numéro ${opts.phone})` : ""}`,
    `Mot de passe : ${opts.password}`,
    ``,
    `Connexion : https://smart-one.pro/login`,
    opts.phone ? `Vous pouvez vous connecter avec cet identifiant OU directement avec votre numéro de téléphone ${opts.phone}.` : "",
    `Changez votre mot de passe depuis votre profil après la première connexion.`,
  ].filter((line) => line !== "").join("\n");
}
