import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Formate un numéro sénégalais avec indicatif et espaces : « +221 77 123 45 67 ».
 *  Accepte « 771234567 », « +221771234567 », « 00221 77 123 45 67 »… Affiché
 *  PARTOUT (fiche publique du QR, école, parent) avec l'indicatif. */
export function formatPhone(phone: string) {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  let digits = raw.replace(/[^\d]/g, "");
  // 00221… → 221…
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("221") && digits.length > 9) digits = digits.slice(3);
  if (digits.length === 9) {
    return `+221 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
  }
  return raw;
}

/** Normalise un numéro : garde uniquement + et chiffres. */
export function normalizePhone(raw: string) {
  let phone = raw.replace(/[^\d+]/g, "");
  if (!phone.startsWith("+")) {
    if (phone.startsWith("221")) phone = `+${phone}`;
    else phone = `+221${phone.replace(/^0+/, "")}`;
  }
  return phone;
}

/** Normalise un nom pour la comparaison (une seule source de vérité) :
 *  sans accents, minuscules, espaces simples. « Marème SOW » = « mareme sow ». */
export function normalizeName(raw: string) {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ─── Formatters Smart Business (noms, durées, jours, distances) ───

/** Nom propre FORCÉ : « fATOU nIANG » → « FATOU NIANG » (majuscules, espaces simples). */
export function formatNomPropre(name: string | null | undefined): string {
  if (!name) return "";
  return name.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();
}

/** Durée humaine : 568 → « 9h28 », 65 → « 1h05 », 28 → « 28 min » — jamais « 628 min ». */
export function formatDuree(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(minutes ?? 0));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

/** Distance lisible : 12 → « 12 m », 2300 → « 2,3 km ». */
export function formatDistance(meters: number | null | undefined): string {
  const m = Math.round(meters ?? 0);
  if (m < 1000) return `${m} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

const JOURS_COURTS = ["", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

/** Jours lisibles : "1,2,3,4,5,6" ou [1..6] → « Lun - Sam » ; "1,3,5" → « Lun, Mer, Ven ». */
export function joursLabel(days: string | number[] | null | undefined): string {
  if (!days) return "";
  const nums = [
    ...new Set(
      (Array.isArray(days) ? days : String(days).split(","))
        .map((d) => Number(String(d).trim()))
        .filter((n) => n >= 1 && n <= 7)
    ),
  ].sort((a, b) => a - b);
  if (nums.length === 0) return "";
  const first = nums[0] as number;
  const last = nums[nums.length - 1] as number;
  if (nums.length === last - first + 1) {
    return nums.length === 1
      ? JOURS_COURTS[first] ?? ""
      : `${JOURS_COURTS[first]} - ${JOURS_COURTS[last]}`;
  }
  return nums.map((n) => JOURS_COURTS[n] ?? "").filter(Boolean).join(", ");
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function formatDateTime(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTime(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export function formatDate(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

export function timeAgo(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000);
  if (seconds < 60) return "à l'instant";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `il y a ${days} j`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

export function googleMapsUrl(query: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query + ", Dakar, Sénégal")}`;
}
