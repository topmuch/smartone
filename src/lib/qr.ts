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

export type ParsedQr =
  | { kind: "member"; id: string }
  | { kind: "house"; code: string }
  | { kind: "invitation"; code: string }
  | { kind: "unknown"; raw: string };

/** Parse le contenu d'un QR scanné. Accepte aussi le code brut (INV-..., MAISON-...). */
export function parseQrPayload(raw: string): ParsedQr {
  const value = raw.trim();
  if (value.startsWith(`${QR_PREFIX}|M:`)) return { kind: "member", id: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|H:`)) return { kind: "house", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith(`${QR_PREFIX}|I:`)) return { kind: "invitation", code: value.slice(QR_PREFIX.length + 3) };
  if (value.startsWith("INV-")) return { kind: "invitation", code: value };
  if (value.startsWith("MAISON-")) return { kind: "house", code: value };
  return { kind: "unknown", raw: value };
}
