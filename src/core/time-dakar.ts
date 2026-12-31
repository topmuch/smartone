// ─────────────────────────────────────────────────────────────
// CORE — Heure / date Dakar (UTC+0, Intl pour la conformité affichage).
// Petit module sans dépendances métier : partagé par school.ts, cameleon.ts
// et les routes API (aucun import circulaire).
// ─────────────────────────────────────────────────────────────

export const DAKAR_TZ = "Africa/Dakar";

export function dakarHourMinute(d: Date): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DAKAR_TZ,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return { hour: Number.isFinite(hour) ? hour : 0, minute: Number.isFinite(minute) ? minute : 0 };
}

/** Date du jour en heure Dakar : YYYY-MM-DD. */
export function dakarDateStr(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DAKAR_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Heure lisible « 8h03 » en heure Dakar. */
export function formatHHhMM(d: Date): string {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: DAKAR_TZ,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const h = parts.find((p) => p.type === "hour")?.value ?? "0";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${Number(h)}h${m}`;
}

/** Jour ISO de la semaine en heure Dakar : 1=lundi … 7=dimanche. */
export function dakarDayOfWeek(d: Date = new Date()): number {
  const label = new Intl.DateTimeFormat("en-US", { timeZone: DAKAR_TZ, weekday: "short" }).format(d);
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return map[label] ?? 1;
}

/** « 08:30 » → 510 minutes depuis minuit. null si invalide. */
export function parseHHMM(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 510 → « 08:30 ». */
export function minutesToHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Bornes locales (Dakar) d'une journée YYYY-MM-DD → [start, end[ en UTC. */
export function dayBounds(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start, end };
}
