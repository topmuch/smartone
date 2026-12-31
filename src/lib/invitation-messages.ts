// ─────────────────────────────────────────────────────────────
// LIB — Messages WhatsApp des invitations (résident → visiteur) et
// normalisation des numéros (indicatif +221 par défaut, Dakar).
// Partagé par la création simple et les lots d'événement.
// ─────────────────────────────────────────────────────────────
import type { Invitation } from "@prisma/client";

/** Normalise un numéro saisi : +221 par défaut (Dakar), tolère espaces/dashs/00. */
export function normalizeGuestPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s().\-]/g, "").trim();
  if (!/^\+?\d{7,15}$/.test(cleaned)) return null;
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("00")) return `+${cleaned.slice(2)}`;
  if (cleaned.startsWith("221")) return `+${cleaned}`;
  return `+221${cleaned}`;
}

/** Lien WhatsApp wa.me — le navigateur ouvre la conversation avec le message prérempli. */
export function waMeLink(phone: string | null | undefined, message: string): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/\D/g, "");
  if (!cleaned) return null;
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(message)}`;
}

export type InvitationMessageContext = {
  guestName: string;
  hostName: string;
  logementName: string;
  residenceName: string;
  startAt: Date;
  endAt: Date;
  qrCode: string;
  codeSecours: string | null;
  origin: string;
};

/** Format « dimanche 5 janvier » pour le message WhatsApp. */
function labelDate(d: Date): string {
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

/** Format « 18h00 » pour le message WhatsApp. */
function labelHeure(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Message WhatsApp envoyé au visiteur à la création de l'invitation :
 * « Bonjour Aïssatou, vous êtes invité(e) chez Moussa Diop, Villa 12, Résidence
 * Almadies, le dimanche 5 janvier de 18h00 à 22h00. Présentez ce QR au vigile à
 * l'entrée : https://smartone.qrtags.pro/i/INV-XXXX. Code de secours : 123456. »
 */
export function buildInvitationWhatsAppMessage(ctx: InvitationMessageContext): string {
  const lien = `${ctx.origin}/i/${ctx.qrCode}`;
  const secours = ctx.codeSecours ? ` Code de secours : ${ctx.codeSecours}.` : "";
  return (
    `Bonjour ${ctx.guestName}, vous êtes invité(e) chez ${ctx.hostName}, ` +
    `${ctx.logementName}, ${ctx.residenceName}, le ${labelDate(ctx.startAt)} ` +
    `de ${labelHeure(ctx.startAt)} à ${labelHeure(ctx.endAt)}. ` +
    `Présentez ce QR au vigile à l'entrée : ${lien}.${secours}`
  );
}

/** Contexte depuis une invitation en base (nom du résident fourni par l'appelant). */
export function messageContextFromInvitation(
  inv: Pick<Invitation, "guestName" | "startAt" | "endAt" | "qrCode" | "codeSecours">,
  extra: { hostName: string; logementName: string; residenceName: string; origin: string }
): InvitationMessageContext {
  return {
    guestName: inv.guestName,
    hostName: extra.hostName,
    logementName: extra.logementName,
    residenceName: extra.residenceName,
    startAt: inv.startAt,
    endAt: inv.endAt,
    qrCode: inv.qrCode,
    codeSecours: inv.codeSecours,
    origin: extra.origin,
  };
}
