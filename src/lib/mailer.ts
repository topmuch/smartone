import nodemailer from "nodemailer";
import { getEmailSettings, isEmailConfigured } from "@/lib/settings";

type MailInput = {
  to: string;
  subject: string;
  text?: string;
  html?: string;
};

/** Envoie un email via le SMTP configuré dans les paramètres superadmin. */
export async function sendEmail({ to, subject, text, html }: MailInput): Promise<{ ok: boolean; error?: string }> {
  if (!(await isEmailConfigured())) {
    return { ok: false, error: "SMTP non configuré dans les paramètres email." };
  }
  const s = await getEmailSettings();
  try {
    const transport = nodemailer.createTransport({
      host: s.host,
      port: Number(s.port) || 587,
      secure: s.secure || Number(s.port) === 465,
      auth: { user: s.user, pass: s.password },
    });
    await transport.sendMail({
      from: s.fromName ? `"${s.fromName}" <${s.fromEmail}>` : s.fromEmail,
      to,
      subject,
      text,
      html,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Envoie le code OTP par email si le compte a un email et que les notifications sont activées. */
export async function sendOtpEmailIfEnabled(phone: string, code: string): Promise<boolean> {
  const s = await getEmailSettings();
  if (!s.notificationsEnabled) return false;
  const user = await import("@/lib/db").then(({ db }) =>
    db.user.findUnique({ where: { phone }, select: { email: true, name: true } })
  );
  if (!user?.email) return false;
  const result = await sendEmail({
    to: user.email,
    subject: `SmartOne — votre code de connexion : ${code}`,
    text: `Bonjour ${user.name},\n\nVotre code SmartOne est : ${code}\n\nCe code expire dans 10 minutes.\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet email.`,
    html: `<p>Bonjour <b>${user.name}</b>,</p><p>Votre code SmartOne est :</p><p style="font-size:28px;font-weight:700;letter-spacing:6px;">${code}</p><p>Ce code expire dans 10 minutes.</p>`,
  });
  return result.ok;
}
