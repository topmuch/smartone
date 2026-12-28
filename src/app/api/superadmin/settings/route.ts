import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import {
  getEmailSettings,
  getSeoSettings,
  saveEmailSettings,
  saveSeoSettings,
} from "@/lib/settings";
import { sendEmail } from "@/lib/mailer";

/** Récupère les paramètres SEO et email (mot de passe masqué). */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const seo = await getSeoSettings();
  const email = await getEmailSettings();
  const emailConfigured = Boolean(email.host && email.user && email.password && email.fromEmail);

  return jsonOk({
    seo,
    email: { ...email, password: emailConfigured ? "********" : "" },
    emailConfigured,
  });
}

/** Mettre à jour les paramètres SEO ou email. */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { section?: string; data?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  if (!body.section || !body.data) return jsonError("Section ou données manquantes.");

  if (body.section === "seo") {
    const d = body.data as Record<string, string>;
    const siteTitle = d.siteTitle?.trim();
    const siteDescription = d.siteDescription?.trim();
    if (siteTitle !== undefined && siteTitle.length > 120) {
      return jsonError("Le titre SEO est trop long (120 caractères max).");
    }
    if (siteDescription !== undefined && siteDescription.length > 400) {
      return jsonError("La description SEO est trop longue (400 caractères max).");
    }
    await saveSeoSettings({
      siteTitle,
      siteDescription,
      keywords: d.keywords?.trim(),
      ogImage: d.ogImage?.trim(),
    });
    return jsonOk({ ok: true, section: "seo" });
  }

  if (body.section === "email") {
    const d = body.data as Record<string, unknown>;
    const current = await getEmailSettings();
    const next = {
      host: typeof d.host === "string" ? d.host.trim() : current.host,
      port: d.port !== undefined ? Number(d.port) || 587 : current.port,
      secure: d.secure !== undefined ? Boolean(d.secure) : current.secure,
      user: typeof d.user === "string" ? d.user.trim() : current.user,
      password: d.password === "********" || !d.password ? current.password : String(d.password),
      fromName: typeof d.fromName === "string" ? d.fromName.trim() : current.fromName,
      fromEmail: typeof d.fromEmail === "string" ? d.fromEmail.trim() : current.fromEmail,
      notificationsEnabled:
        d.notificationsEnabled !== undefined ? Boolean(d.notificationsEnabled) : current.notificationsEnabled,
    };
    if (next.host && !/^[^\s@]+$/.test(next.host)) return jsonError("Hôte SMTP invalide.");
    if (next.fromEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.fromEmail)) {
      return jsonError("Adresse d'expédition invalide.");
    }
    if (next.notificationsEnabled && (!next.host || !next.user || !next.password || !next.fromEmail)) {
      return jsonError(
        "Les notifications email exigent un hôte, un utilisateur, un mot de passe et une adresse d'expédition."
      );
    }
    await saveEmailSettings(next);
    return jsonOk({ ok: true, section: "email", emailConfigured: Boolean(next.host && next.user && next.password && next.fromEmail) });
  }

  return jsonError("Section inconnue (seo ou email attendus).");
}

/** Envoie un email de test à l'adresse fournie pour valider la configuration SMTP. */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { to?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }
  const to = body.to?.trim().toLowerCase();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return jsonError("Adresse email de test invalide.");
  }

  const result = await sendEmail({
    to,
    subject: "SmartOne — email de test",
    text: "Configuration SMTP valide. Vos notifications SmartOne arriveront bien depuis ce serveur.",
    html: "<p>Configuration SMTP <b>valide</b>.</p><p>Vos notifications SmartOne arriveront bien depuis ce serveur.</p>",
  });
  if (!result.ok) return jsonError(`Échec de l'envoi : ${result.error}`, 502);
  return jsonOk({ ok: true });
}
