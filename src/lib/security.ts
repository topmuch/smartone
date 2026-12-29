/**
 * Normalise une plaque au format sénégalais officiel : LL-NNNN-AA
 * (2 lettres région + 3-4 chiffres + 2 lettres série). Accepte les saisies
 * compactes "DK1234AB", avec espaces ou tirets déjà présents.
 */
export function normalizePlate(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[\s.-]+/g, "");
  const m = cleaned.match(/^([A-Z]{1,3})(\d{3,4})([A-Z]{1,2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return raw.toUpperCase().replace(/\s+/g, "").replace(/\.+/g, "-");
}
