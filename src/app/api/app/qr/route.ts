import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { qrDataUrl } from "@/lib/qr";

/**
 * GET /api/app/qr?payload=SMART1|E:EVR-XXXX — image QR authentifiée pour les QR
 * générés côté résident (événement, livreur…). Protégé par session SmartOne.
 */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT", "GUARD", "MANAGER", "SUPERADMIN"]);
  if (error) return error;

  const payload = new URL(request.url).searchParams.get("payload");
  if (!payload || payload.length > 500) return jsonError("Payload QR manquant ou invalide.");

  const dataUrl = await qrDataUrl(payload, 360);
  return jsonOk({ qrUrl: dataUrl });
}
