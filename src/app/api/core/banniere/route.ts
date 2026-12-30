// Bannière plateforme — lecture publique (aucune donnée sensible).
import { getBanniereSysteme } from "@/lib/settings";
import { jsonOk } from "@/lib/api";

export async function GET() {
  const banniere = await getBanniereSysteme();
  return jsonOk({
    actif: banniere.actif,
    type: banniere.type,
    message: banniere.message,
  });
}
