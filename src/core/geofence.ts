// ─────────────────────────────────────────────────────────────
// CORE — Geofence GPS (Smart Business + caméléon)
// Refus automatique du pointage si l'employé n'est pas dans le rayon
// de la boutique (distance haversine ≤ rayon configurable).
// ─────────────────────────────────────────────────────────────

const EARTH_RADIUS_M = 6_371_000;

/** Distance orthodromique en mètres entre deux points WGS84. */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** True si le point est dans le rayon du centre (mètres). */
export function isWithinRadius(
  lat: number,
  lng: number,
  centerLat: number,
  centerLng: number,
  radiusM: number
): boolean {
  return haversineMeters(lat, lng, centerLat, centerLng) <= radiusM;
}

/** Parse les détails d'une unité boutique : { lat, lng, rayonM, horaireParJour, joursFermes }. */
export function parseBoutiqueDetails(details: string | null | undefined): {
  lat: number | null;
  lng: number | null;
  rayonM: number;
  horaireParJour: Record<string, { openHour: number; closeHour: number }>;
  /** Jours de fermeture hebdomadaire (1 = lundi … 7 = dimanche) : scan refusé toute la journée. */
  joursFermes: number[];
} {
  try {
    const parsed = JSON.parse(details || "{}");
    return {
      lat: typeof parsed.lat === "number" ? parsed.lat : null,
      lng: typeof parsed.lng === "number" ? parsed.lng : null,
      rayonM: typeof parsed.rayonM === "number" && parsed.rayonM > 0 ? parsed.rayonM : 150,
      horaireParJour:
        parsed.horaireParJour && typeof parsed.horaireParJour === "object"
          ? parsed.horaireParJour
          : {},
      joursFermes: Array.isArray(parsed.joursFermes)
        ? [
            ...new Set(
              (parsed.joursFermes as unknown[])
                .map((n) => Number(n))
                .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7)
            ),
          ]
        : [],
    };
  } catch {
    return { lat: null, lng: null, rayonM: 150, horaireParJour: {}, joursFermes: [] };
  }
}
