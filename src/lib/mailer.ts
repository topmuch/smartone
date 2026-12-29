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
