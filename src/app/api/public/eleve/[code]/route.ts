// ─────────────────────────────────────────────────────────────
// PUBLIC — Carte caméléon élève par carteCode (SANS authentification).
// GET /api/public/eleve/[code] → fiche école pendant les cours,
// fiche de secours (tuteurs + zone) hors horaires. Données non sensibles.
// ─────────────────────────────────────────────────────────────
import { jsonError, jsonOk } from "@/lib/api";
import { getPublicEleveData } from "@/core/school";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const data = await getPublicEleveData(code);
  if (!data) return jsonError("Carte introuvable", 404);
  return jsonOk(data);
}
