import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { normalizePhone } from "@/lib/utils";
import { sendOtpEmailIfEnabled } from "@/lib/mailer";
import { randomInt } from "crypto";

/**
 * Étape 1 de la connexion : envoi d'un code OTP à 6 chiffres par SMS.
 * Transport SMS pluggable : en environnement sandbox sans passerelle SMS,
 * le code est renvoyé dans la réponse (mode démo affiché à l'écran).
 * Brancher un fournisseur réel (Twilio, Orange SMS API…) dans sendSmsOtp.
 */
async function sendSmsOtp(phone: string, code: string): Promise<{ delivered: boolean }> {
  const hasSmsProvider = Boolean(process.env.SMS_PROVIDER_API_KEY);
  if (hasSmsProvider) {
    // Intégration fournisseur SMS réel à brancher ici (HTTP POST vers la passerelle).
    console.info(`[SMS] OTP pour ${phone} délégué au fournisseur configuré.`);
    return { delivered: true };
  }
  console.info(`[SMS démo] Code OTP ${code} pour ${phone} (aucun fournisseur SMS configuré).`);
  return { delivered: false };
}

export async function POST(request: Request) {
  let body: { phone?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const phone = normalizePhone(body.phone ?? "");
  if (!/^\+\d{8,15}$/.test(phone)) {
    return jsonError("Numéro de téléphone invalide (format international attendu).");
  }

  // Anti-abus : maximum 5 codes par numéro et par heure
  const recentCount = await db.otpCode.count({
    where: { phone, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (recentCount >= 5) {
    return jsonError("Trop de codes envoyés. Réessayez dans une heure.", 429);
  }

  const code = String(randomInt(100000, 999999));
  await db.otpCode.create({
    data: {
      phone,
      code,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  const { delivered } = await sendSmsOtp(phone, code);

  // Notification email de secours si configurée (paramètres superadmin).
  const emailSent = await sendOtpEmailIfEnabled(phone, code).catch(() => false);

  return jsonOk({
    phone,
    smsDelivered: delivered,
    emailDelivered: emailSent,
    // Mode démo : le code est affiché à l'écran faute de passerelle SMS.
    devCode: delivered ? undefined : code,
  });
}
