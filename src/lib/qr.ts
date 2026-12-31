import QRCode from "qrcode";
import { randomBytes } from "crypto";
import { QR_PREFIX } from "@/lib/constants";

/** Génère une data URL PNG du QR code (couleurs SmartOne : vert émeraude sur blanc). */
export async function qrDataUrl(text: string, size = 512) {
  return QRCode.toDataURL(text, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#064e3b", light: "#ffffff" },
  });
}

/** Code court lisible pour les invitations, ex : INV-7FK2A9 */
export function generateInvitationCode() {
  const bytes = randomBytes(4).toString("hex").toUpperCase();
  return `INV-${bytes}`;
}

/** Code de secours à 6 chiffres d'une invitation — mêmes règles que le QR
 *  (usage unique : 1 entrée + 1 sortie, même fenêtre horaire). Le vigile le
 *  saisit à la main quand le visiteur n'a pas de smartphone ou plus de batterie. */
export function generateCodeSecours(): string {
  return String(100_000 + Math.floor(Math.random() * 900_000));
}

/** Code QR Maison unique par logement, ex : MAISON-4X9K2Q */
export function generateHouseCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `MAISON-${bytes}`;
}

export function memberQrPayload(userId: string) {
  return `${QR_PREFIX}|M:${userId}`;
}

export function houseQrPayload(qrHouseCode: string) {
  return `${QR_PREFIX}|H:${qrHouseCode}`;
}

export function invitationQrPayload(qrCode: string) {
  return `${QR_PREFIX}|I:${qrCode}`;
}

/** QR réservation d'espace commun : SMART1|R:RES-XXXXXX */
export function reservationQrPayload(qrCode: string) {
  return `${QR_PREFIX}|R:${qrCode}`;
}

/** QR personnel de maison : SMART1|S:STAFF-XXXXXX */
export function staffQrPayload(qrCode: string) {
  return `${QR_PREFIX}|S:${qrCode}`;
}

/** QR accès visiteur prof / cours : SMART1|C:CRS-XXXXXX */
export function coursQrPayload(qrCode: string) {
  return `${QR_PREFIX}|C:${qrCode}`;
}

/** QR livreur marketplace : SMART1|O:CMD-XXXXXX — scanné à l'entrée puis à la villa */
export function commandeQrPayload(qrCode: string) {
  return `${QR_PREFIX}|O:${qrCode}`;
}

/** QR inscription événement : SMART1|E:EVR-XXXXXX */
export function evenementQrPayload(qrCode: string) {
  return `${QR_PREFIX}|E:${qrCode}`;
}

export function generateCommandeCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `CMD-${bytes}`;
}

export function generateEvenementToken() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `EVT-${bytes}`;
}

export function generateInscriptionCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `EVR-${bytes}`;
}

export function generateReservationCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `RES-${bytes}`;
}

export function generateStaffCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `STAFF-${bytes}`;
}

export function generateCoursCode() {
  const bytes = randomBytes(3).toString("hex").toUpperCase();
  return `CRS-${bytes}`;
}

export type ParsedQr =
  | { kind: "member"; id: string }
  | { kind: "house"; code: string }
  | { kind: "invitation"; code: string }
  | { kind: "reservation"; code: string }
  | { kind: "staff"; code: string }
  | { kind: "cours"; code: string }
  | { kind: "commande"; code: string }
  | { kind: "evenement"; code: string }
  | { kind: "unknown"; raw: string };

/** Parse le contenu d'un QR scanné. Accepte aussi le code brut (INV-..., MAISON-..., RES-...). */
export function parseQrPayload(raw: string): ParsedQr {
  const value = raw.trim();
  if (value.startsWith(`${QR_PREFIX}|M:`)) return { kind: "member", id: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|H:`)) return { kind: "house", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|I:`)) return { kind: "invitation", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|R:`)) return { kind: "reservation", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|S:`)) return { kind: "staff", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|C:`)) return { kind: "cours", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|O:`)) return { kind: "commande", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|E:`)) return { kind: "evenement", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith("INV-")) return { kind: "invitation", code: value };
  if (value.startsWith("MAISON-")) return { kind: "house", code: value };
  if (value.startsWith("RES-")) return { kind: "reservation", code: value };
  if (value.startsWith("STAFF-")) return { kind: "staff", code: value };
  if (value.startsWith("CRS-")) return { kind: "cours", code: value };
  if (value.startsWith("CMD-")) return { kind: "commande", code: value };
  if (value.startsWith("EVR-")) return { kind: "evenement", code: value };
  return { kind: "unknown", raw: value };
}
