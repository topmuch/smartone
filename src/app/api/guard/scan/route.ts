import { requireApiUser, jsonError, jsonOk } from "@/lib/api";
import { processScan } from "@/lib/scan";

/** POST /api/guard/scan — traite un scan guérite (QR membre, QR invitation ou code brut). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Corps de requête invalide", 400);
  }

  const { code, direction } = (body ?? {}) as { code?: unknown; direction?: unknown };
  if (typeof code !== "string" || code.trim().length === 0) {
    return jsonError("Code manquant", 400);
  }
  if (direction !== "ENTRY" && direction !== "EXIT") {
    return jsonError("Direction invalide : ENTRY ou EXIT attendu", 400);
  }
  if (!user.residenceId) {
    return jsonError("Aucune résidence affectée à ce compte gardien", 403);
  }

  try {
    const result = await processScan({
      rawCode: code,
      direction,
      guardId: user.id,
      guardName: user.name,
      residenceId: user.residenceId,
    });
    return jsonOk({ result });
  } catch {
    return jsonError("Erreur lors du traitement du scan", 500);
  }
}
