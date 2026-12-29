// ─────────────────────────────────────────────────────────────
// CORE — QR rotatif anti-triche (Smart Business)
// TOTP RFC 6238 simplifié : le code change toutes les 30 secondes.
// Une photo du QR envoyée à un collègue est périmée en 30 s, et même
// pendant la fenêtre le serveur accepte ±1 fenêtre seulement.
// Le secret ne quitte JAMAIS le serveur : l'app employé redemande le
// QR affiché toutes les 30 s (endpoint dédié).
// ─────────────────────────────────────────────────────────────
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const TOTP_STEP_SECONDS = 30;

/** Secret TOTP d'un employé (16 octets hexadécimaux — jamais exposé au client). */
export function newTotpSecret(): string {
  return randomBytes(16).toString("hex");
}

/** Code TOTP 6 chiffres pour un temps donné (fenêtre de 30 s). */
export function totpAt(secretHex: string, timeMs: number = Date.now()): string {
  const counter = Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", Buffer.from(secretHex, "hex")).update(buf).digest();
  const last = mac[mac.length - 1] ?? 0;
  const idx = last & 0x0f;
  const b0 = mac[idx] ?? 0;
  const b1 = mac[idx + 1] ?? 0;
  const b2 = mac[idx + 2] ?? 0;
  const b3 = mac[idx + 3] ?? 0;
  const bin =
    ((b0 & 0x7f) << 24) | ((b1 & 0xff) << 16) | ((b2 & 0xff) << 8) | (b3 & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

/** Vérification avec tolérance ±window fenêtres (horloge du téléphone décalée). */
export function verifyTotp(secretHex: string, code: string, window = 1): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  for (let w = -window; w <= window; w++) {
    const expected = totpAt(secretHex, Date.now() + w * TOTP_STEP_SECONDS * 1000);
    const a = Buffer.from(expected);
    const b = Buffer.from(code);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

/** QR rotatif d'un employé : "EMP-<employeId>-<code>" — affiché dans sa PWA, régénéré toutes les 30 s. */
export function buildRotatifQr(employeId: string, secretHex: string, timeMs = Date.now()): string {
  return `EMP-${employeId}-${totpAt(secretHex, timeMs)}`;
}

/** Temps restant avant régénération (secondes), pour l'affichage du compte à rebours. */
export function totpSecondsRemaining(timeMs = Date.now()): number {
  return TOTP_STEP_SECONDS - Math.floor((timeMs / 1000) % TOTP_STEP_SECONDS);
}

export function parseRotatifQr(payload: string): { employeId: string; code: string } | null {
  const m = payload.match(/^EMP-([A-Za-z0-9_]+)-(\d{6})$/);
  const employeId = m?.[1];
  const code = m?.[2];
  if (!m || !employeId || !code) return null;
  return { employeId, code };
}

/** Vérifie le QR rotatif contre le secret d'un employé. */
export function verifyRotatifQr(payload: string, secretHex: string, expectedEmployeId?: string): boolean {
  const parsed = parseRotatifQr(payload);
  if (!parsed) return false;
  if (expectedEmployeId && parsed.employeId !== expectedEmployeId) return false;
  return verifyTotp(secretHex, parsed.code, 1);
}
