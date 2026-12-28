/**
 * Helpers horaires partagés.
 * Dakar est en UTC+0 : l'heure serveur (UTC) correspond à l'heure locale,
 * on manipule donc les dates sans conversion de fuseau.
 */

export function dateStr(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function monthStr(d: Date = new Date()): string {
  return d.toISOString().slice(0, 7);
}

export function minutesNow(d: Date = new Date()): number {
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function minutesToLabel(min: number): string {
  return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
}

export type Slot = { startMin: number; endMin: number };

/** Créneaux d'un espace pour une journée (bornés par openHour/closeHour). */
export function slotsForEspace(espace: { openHour: number; closeHour: number; slotMinutes: number }): Slot[] {
  const out: Slot[] = [];
  for (let m = espace.openHour * 60; m + espace.slotMinutes <= espace.closeHour * 60; m += espace.slotMinutes) {
    out.push({ startMin: m, endMin: m + espace.slotMinutes });
  }
  return out;
}

const DAY_LABELS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

export function dayLabel(dateStrValue: string): string {
  const d = new Date(`${dateStrValue}T12:00:00Z`);
  return DAY_LABELS[d.getUTCDay()] ?? "";
}

export function addDaysStr(dateStrValue: string, days: number): string {
  const d = new Date(`${dateStrValue}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return dateStr(d);
}

/** Date ISO complète correspondant à dateStr + startMin (pour comparaisons absolues). */
export function slotDateTime(dateStrValue: string, min: number): Date {
  return new Date(new Date(`${dateStrValue}T00:00:00.000Z`).getTime() + min * 60000);
}

// ─────────────────────────────────────────────────────────────
// Disponibilités des profs de cours à domicile
// ─────────────────────────────────────────────────────────────

/** Plage par défaut si le prof n'a pas configuré ses disponibilités : 8h–22h tous les jours. */
export const DEFAULT_DISPO_START_HOUR = 8;
export const DEFAULT_DISPO_END_HOUR = 22;

export type DayDispo = { startHour: number; endHour: number };
/** JSON { "1": {startHour,endHour}, … } — clé = jour ISO (1 = lundi … 7 = dimanche). */
export type Disponibilites = Record<string, DayDispo>;

export function parseDisponibilites(raw: string | null | undefined): Disponibilites {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Disponibilites = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^[1-7]$/.test(k)) continue;
      const d = v as { startHour?: unknown; endHour?: unknown };
      const startHour = Math.max(0, Math.min(23, Math.round(Number(d.startHour))));
      const endHour = Math.max(1, Math.min(24, Math.round(Number(d.endHour))));
      if (Number.isFinite(d.startHour) && Number.isFinite(d.endHour) && endHour > startHour) {
        out[k] = { startHour, endHour };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Jour ISO (1 = lundi … 7 = dimanche) d'une date YYYY-MM-DD. */
export function isoWeekday(dateStrValue: string): number {
  const d = new Date(`${dateStrValue}T12:00:00Z`);
  const js = d.getUTCDay(); // 0 = dimanche
  return js === 0 ? 7 : js;
}

/** Plage horaire autorisée du prof pour la date donnée (fallback 8h-22h). */
export function dispoForDate(dispo: Disponibilites, dateStrValue: string): DayDispo {
  const configured = dispo[String(isoWeekday(dateStrValue))];
  if (configured) return configured;
  return { startHour: DEFAULT_DISPO_START_HOUR, endHour: DEFAULT_DISPO_END_HOUR };
}
