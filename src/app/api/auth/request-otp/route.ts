import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { normalizePhone } from "@/lib/utils";
import { sendOtpEmailIfEnabled } from "@/lib/mailer";
import { sendSms, isSmsConfigured } from "@/lib/whatsapp";
import { randomInt } from "crypto";

/**
 * Étape 1 de la connexion : envoi d'un code OTP à 6 chiffres.
 * Transports réels, par ordre de priorité :
 *   1. SMS Twilio (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_SMS_FROM)
 *   2. Email SMTP activé dans les paramètres superadmin (sendOtpEmailIfEnabled)
 * En développement uniquement (NODE_ENV !== "production"), si aucun transport
 * n'est configuré, le code est renvoyé dans la réponse pour pouvoir tester l'app
 * sans passerelle SMS — jamais en production.
 */
async function sendSmsOtp(phone: string, code: string): Promise<{ delivered: boolean; error?: string }> {
  if (!isSmsConfigured()) return { delivered: false, error: "SMS non configuré." };
  const res = await sendSms(phone, `SmartOne : votre code de connexion est ${code}. Valable 10 minutes.`);
  if (!res.ok) {
    console.error("[sms] envoi OTP impossible:", res.error);
    return { delivered: false, error: res.error };
  }
  return { delivered: true };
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

  const sms = await sendSmsOtp(phone, code);

  // Notification email de secours si configurée (paramètres superadmin).
  const emailSent = await sendOtpEmailIfEnabled(phone, code).catch(() => false);

  const isDevelopment = process.env.NODE_ENV !== "production";
  const noTransport = !sms.delivered && !emailSent;
  if (noTransport && !isDevelopment) {
    return jsonError(
      "Transport de code non configuré sur le serveur : définissez TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN et TWILIO_SMS_FROM (SMS), ou activez les notifications email SMTP dans les paramètres.",
      503
    );
  }

  return jsonOk({
    phone,
    smsDelivered: sms.delivered,
    emailDelivered: emailSent,
    // Développement uniquement : le code est renvoyé pour tester sans passerelle SMS. Jamais en production.
    devCode: !sms.delivered && !emailSent && isDevelopment ? code : undefined,
  });
}
