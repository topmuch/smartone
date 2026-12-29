/**
 * Envoi réel de messages WhatsApp et SMS via l'API Twilio.
 * https://www.twilio.com/docs/whatsapp/api
 *
 * Variables d'environnement requises :
 *   TWILIO_ACCOUNT_SID     ex : ACxxxxxxxx…
 *   TWILIO_AUTH_TOKEN
 *   TWILIO_WHATSAPP_FROM   ex : whatsapp:+14155238886 (numéro approuvé Twilio)
 *   TWILIO_SMS_FROM        ex : +221770000000 (numéro SMS, pour l'alerte médecin de garde)
 */

export function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_FROM
  );
}

export function isSmsConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_SMS_FROM
  );
}

/** Normalise un numéro au format E.164 (tolère les espaces et le préfixe 00). */
function normalizePhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s().-]/g, "");
  if (!/^\+?\d{8,15}$/.test(cleaned)) return null;
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("00")) return `+${cleaned.slice(2)}`;
  return `+${cleaned}`;
}

type TwilioSendResult = { ok: boolean; sid?: string; error?: string };

async function twilioSend(to: string, from: string, body: string): Promise<TwilioSendResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const authToken = process.env.TWILIO_AUTH_TOKEN!;
  const basic = Buffer.from(`${sid}:${authToken}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ From: from, To: to, Body: body.slice(0, 1500) }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok || !payload || typeof payload !== "object") {
    const detail =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message?: unknown }).message)
        : `HTTP ${res.status}`;
    return { ok: false, error: detail };
  }
  const data = payload as { sid?: string };
  if (!data.sid) return { ok: false, error: "Réponse Twilio sans identifiant de message." };
  return { ok: true, sid: data.sid };
}

/** Envoie un message WhatsApp réel. Retourne le résultat (ok = accepté par Twilio). */
export async function sendWhatsApp(to: string, body: string): Promise<TwilioSendResult> {
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!from) return { ok: false, error: "WhatsApp non configuré (TWILIO_WHATSAPP_FROM absent)." };
  const phone = normalizePhone(to);
  if (!phone) return { ok: false, error: "Numéro WhatsApp invalide." };
  return twilioSend(`whatsapp:${phone}`, from, body);
}

/** Envoie un SMS réel (utilisé pour joindre le médecin de garde lors d'un SOS). */
export async function sendSms(to: string, body: string): Promise<TwilioSendResult> {
  const from = process.env.TWILIO_SMS_FROM;
  if (!from) return { ok: false, error: "SMS non configuré (TWILIO_SMS_FROM absent)." };
  const phone = normalizePhone(to);
  if (!phone) return { ok: false, error: "Numéro SMS invalide." };
  return twilioSend(phone, from, body);
}
