import { db } from "@/lib/db";

export type SeoSettings = {
  siteTitle: string;
  siteDescription: string;
  keywords: string;
  ogImage: string;
};

export type EmailSettings = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  fromName: string;
  fromEmail: string;
  notificationsEnabled: boolean;
};

const SEO_KEY = "seo";
const EMAIL_KEY = "email";

export const DEFAULT_SEO: SeoSettings = {
  siteTitle: "SmartOne — Résidences connectées de luxe à Dakar",
  siteDescription:
    "Savoir qui entre, qui est à la maison, et gérer toute la vie de la résidence depuis le téléphone. QR temps réel pour résidences sécurisées à Dakar : Almadies, Ngor, Mermoz, Fann.",
  keywords:
    "résidence sécurisée Dakar, QR accès, syndic, Almadies, Ngor, Mermoz, Fann, gardien, PWA",
  ogImage: "",
};

export const DEFAULT_EMAIL: EmailSettings = {
  host: "",
  port: 587,
  secure: false,
  user: "",
  password: "",
  fromName: "SmartOne",
  fromEmail: "",
  notificationsEnabled: false,
};

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await db.setting.findUnique({ where: { key } });
    if (!row) return fallback;
    return { ...fallback, ...(JSON.parse(row.value) as Partial<T>) };
  } catch {
    return fallback;
  }
}

async function writeSetting(key: string, value: unknown) {
  await db.setting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(value) },
    update: { value: JSON.stringify(value) },
  });
}

export function getSeoSettings() {
  return readSetting<SeoSettings>(SEO_KEY, DEFAULT_SEO);
}

export function saveSeoSettings(data: Partial<SeoSettings>) {
  return readSetting<SeoSettings>(SEO_KEY, DEFAULT_SEO).then((current) =>
    writeSetting(SEO_KEY, { ...current, ...data })
  );
}

export function getEmailSettings() {
  return readSetting<EmailSettings>(EMAIL_KEY, DEFAULT_EMAIL);
}

export function saveEmailSettings(data: Partial<EmailSettings>) {
  return readSetting<EmailSettings>(EMAIL_KEY, DEFAULT_EMAIL).then((current) =>
    writeSetting(EMAIL_KEY, { ...current, ...data })
  );
}

/** Le SMTP est-il configuré pour envoyer de vrais emails ? */
export async function isEmailConfigured() {
  const s = await getEmailSettings();
  return Boolean(s.host && s.user && s.password && s.fromEmail);
}

// ── Réglages plateforme supplémentaires (superadmin) ──────────────────────

const BANNIERE_KEY = "banniere_systeme";
const VILLES_KEY = "villes";
const CATEGORIES_KEY = "categories_partenaires";
const CLES_KEY = "cles_paiement";
const FORMULES_KEY = "formules_prix";

export type BanniereSysteme = {
  actif: boolean;
  type: "INFO" | "MAINTENANCE" | "PROMO";
  message: string;
};

export type ClesPaiement = {
  waveApiKey: string;
  omApiKey: string;
  fraisPourcent: number;
};

export type FormulesPrix = {
  CITE: { TRIAL: number; STANDARD: number; PREMIUM: number };
  SCHOOL: { TRIAL: number; STANDARD: number; PREMIUM: number };
  BUSINESS: { TRIAL: number; STANDARD: number; PREMIUM: number };
};

export const DEFAULT_BANNIERE: BanniereSysteme = { actif: false, type: "INFO", message: "" };

export const DEFAULT_CLES: ClesPaiement = { waveApiKey: "", omApiKey: "", fraisPourcent: 1.5 };

export const DEFAULT_FORMULES: FormulesPrix = {
  CITE: { TRIAL: 0, STANDARD: 2000, PREMIUM: 3500 },
  SCHOOL: { TRIAL: 0, STANDARD: 1500, PREMIUM: 3000 },
  BUSINESS: { TRIAL: 0, STANDARD: 3000, PREMIUM: 5000 },
};

export function getBanniereSysteme() {
  return readSetting<BanniereSysteme>(BANNIERE_KEY, DEFAULT_BANNIERE);
}

export function saveBanniereSysteme(data: Partial<BanniereSysteme>) {
  return readSetting<BanniereSysteme>(BANNIERE_KEY, DEFAULT_BANNIERE).then((c) =>
    writeSetting(BANNIERE_KEY, { ...c, ...data })
  );
}

export function getVilles(): Promise<string[]> {
  return readSetting<{ list: string[] }>(VILLES_KEY, {
    list: ["Dakar", "Saly", "Thiès", "Saint-Louis", "Mbour"],
  }).then((v) => v.list);
}

export function saveVilles(list: string[]) {
  return writeSetting(VILLES_KEY, { list });
}

export function getCategoriesPartenaires(): Promise<string[]> {
  return readSetting<{ list: string[] }>(CATEGORIES_KEY, {
    list: ["Artisans", "Médecins", "Services", "Boutiques", "Pharmacies", "Électriciens", "Plombiers"],
  }).then((v) => v.list);
}

export function saveCategoriesPartenaires(list: string[]) {
  return writeSetting(CATEGORIES_KEY, { list });
}

export function getClesPaiement() {
  return readSetting<ClesPaiement>(CLES_KEY, DEFAULT_CLES);
}

export function saveClesPaiement(data: Partial<ClesPaiement>) {
  return readSetting<ClesPaiement>(CLES_KEY, DEFAULT_CLES).then((c) => writeSetting(CLES_KEY, { ...c, ...data }));
}

export function getFormulesPrix() {
  return readSetting<FormulesPrix>(FORMULES_KEY, DEFAULT_FORMULES);
}

export function saveFormulesPrix(data: Partial<FormulesPrix>) {
  return readSetting<FormulesPrix>(FORMULES_KEY, DEFAULT_FORMULES).then((c) =>
    writeSetting(FORMULES_KEY, { ...c, ...data })
  );
}
