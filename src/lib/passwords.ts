import { compare, hash } from "bcryptjs";

/**
 * Mots de passe réels (bcrypt) pour la connexion email + mot de passe.
 * La connexion SMS par OTP reste disponible en parallèle.
 */

const BCRYPT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, passwordHash: string): Promise<boolean> {
  return compare(plain, passwordHash);
}

/** Email valide et normalisé (minuscules) ou null. */
export function normalizeEmail(raw: string): string | null {
  const email = (raw ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 190) return null;
  return email;
}

/** Politique de mot de passe : 8 caractères minimum, lettres + chiffres. Retourne une erreur ou null. */
export function validatePasswordStrength(password: string): string | null {
  if (typeof password !== "string" || password.length < 8) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (password.length > 128) {
    return "Le mot de passe ne doit pas dépasser 128 caractères.";
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return "Le mot de passe doit contenir au moins une lettre et un chiffre.";
  }
  return null;
}
