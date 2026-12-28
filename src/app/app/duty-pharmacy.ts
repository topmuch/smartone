/**
 * Logique partagée « pharmacie de garde » :
 * période courante (8h–20h = jour, sinon nuit) puis sélection de la pharmacie de garde.
 */

export type DutyPeriod = "DAY" | "NIGHT";

export type PharmacyLike = {
  dutyPeriod: string | null;
  isOnDuty: boolean;
};

/** Heure serveur locale : 8h–20h → jour, sinon nuit. */
export function currentDutyPeriod(now: Date = new Date()): DutyPeriod {
  const hour = now.getHours();
  return hour >= 8 && hour < 20 ? "DAY" : "NIGHT";
}

export function dutyPeriodLabel(period: DutyPeriod): string {
  return period === "DAY" ? "jour" : "nuit";
}

/**
 * Pharmacie de garde à afficher : d'abord celle dont la période de garde
 * correspond à la période courante et qui est de garde, sinon n'importe laquelle de garde.
 */
export function pickDutyPharmacy<T extends PharmacyLike>(pharmacies: T[], now: Date = new Date()): T | null {
  const period = currentDutyPeriod(now);
  const matching = pharmacies.find((p) => p.isOnDuty && p.dutyPeriod === period);
  if (matching) return matching;
  return pharmacies.find((p) => p.isOnDuty) ?? null;
}
