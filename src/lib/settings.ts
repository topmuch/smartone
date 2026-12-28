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
