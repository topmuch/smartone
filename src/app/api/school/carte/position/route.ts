// ─────────────────────────────────────────────────────────────
// PUBLIC (carte caméléon) — partage VOLONTAIRE de position par la personne
// qui a trouvé l'enfant : l'alerte arrive aux parents et à l'école avec la
// position. Journal scellé (URGENCE_SCAN + GPS).
// POST JSON { code, lat, lng }
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { alerteScanUrgence } from "@/core/cameleon";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code : null;
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  if (!code || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return jsonError("code, lat et lng requis", 400);
  }
  const clean = code.trim().toUpperCase();
  if (!/^ELV-[A-Z0-9]{4,10}$/.test(clean)) return jsonError("code invalide", 400);
  const eleve = await db.eleve.findUnique({
    where: { carteCode: clean },
    select: { id: true, organisationId: true },
  });
  if (!eleve) return jsonError("Carte introuvable", 404);

  const result = await alerteScanUrgence(eleve.organisationId, eleve.id, { lat, lng });
  return jsonOk({ ok: true, ...result });
}
