import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import {
  getEmailSettings,
  getSeoSettings,
  saveEmailSettings,
  saveSeoSettings,
  getBanniereSysteme,
  getVilles,
  getCategoriesPartenaires,
  getClesPaiement,
  getFormulesPrix,
  saveVilles,
  saveCategoriesPartenaires,
  saveClesPaiement,
  saveFormulesPrix,
} from "@/lib/settings";
import { sendEmail } from "@/lib/mailer";

/** Récupère les paramètres SEO et email (mot de passe masqué). */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const [seo, email, systeme] = await Promise.all([
    getSeoSettings(),
    getEmailSettings(),
    loadSysteme(),
  ]);
  const emailConfigured = Boolean(email.host && email.user && email.password && email.fromEmail);

  return jsonOk({
    seo,
    email: { ...email, password: emailConfigured ? "********" : "" },
    emailConfigured,
    systeme,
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

  if (body.section === "systeme") {
    const d = body.data as Record<string, unknown>;
    if (Array.isArray(d.villes)) await saveVilles((d.villes as string[]).map((v) => String(v).trim()).filter(Boolean));
    if (Array.isArray(d.categories)) await saveCategoriesPartenaires((d.categories as string[]).map((v) => String(v).trim()).filter(Boolean));
    if (d.cles && typeof d.cles === "object") {
      const c = d.cles as Record<string, unknown>;
      await saveClesPaiement({
        waveApiKey: typeof c.waveApiKey === "string" && c.waveApiKey !== "********" ? c.waveApiKey : undefined,
        omApiKey: typeof c.omApiKey === "string" && c.omApiKey !== "********" ? c.omApiKey : undefined,
        fraisPourcent: Number(c.fraisPourcent) || 1.5,
      });
    }
    if (d.formules && typeof d.formules === "object") {
      const f = d.formules as Record<string, Record<string, number>>;
      await saveFormulesPrix({
        CITE: {
          TRIAL: Number(f.CITE?.TRIAL) || 0,
          STANDARD: Number(f.CITE?.STANDARD) || 2000,
          PREMIUM: Number(f.CITE?.PREMIUM) || 3500,
        },
        SCHOOL: {
          TRIAL: Number(f.SCHOOL?.TRIAL) || 0,
          STANDARD: Number(f.SCHOOL?.STANDARD) || 1500,
          PREMIUM: Number(f.SCHOOL?.PREMIUM) || 3000,
        },
        BUSINESS: {
          TRIAL: Number(f.BUSINESS?.TRIAL) || 0,
          STANDARD: Number(f.BUSINESS?.STANDARD) || 3000,
          PREMIUM: Number(f.BUSINESS?.PREMIUM) || 5000,
        },
      });
    }
    return jsonOk({ ok: true });
  }

  return jsonError("Section inconnue (seo, email ou systeme attendus).");
}

async function loadSysteme() {
  const [villes, categories, cles, formules, banniere] = await Promise.all([
    getVilles(),
    getCategoriesPartenaires(),
    getClesPaiement(),
    getFormulesPrix(),
    getBanniereSysteme(),
  ]);
  const clesConfigured = Boolean(cles.waveApiKey || cles.omApiKey);
  return {
    villes,
    categories,
    cles: { ...cles, waveApiKey: cles.waveApiKey ? "********" : "", omApiKey: cles.omApiKey ? "********" : "", clesConfigured },
    formules,
    banniere,
  };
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
