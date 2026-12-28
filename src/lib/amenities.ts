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
