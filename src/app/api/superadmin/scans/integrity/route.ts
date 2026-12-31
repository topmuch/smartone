// Vérification de la chaîne de hash d'une organisation (journal infalsifiable).
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { verifyScanChain } from "@/core/scan-journal";

export async function GET(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const url = new URL(request.url);
  const organisationId = url.searchParams.get("organisationId");
  if (!organisationId) return jsonError("organisationId requis", 400);
  const org = await db.organisation.findUnique({ where: { id: organisationId }, select: { name: true } });
  if (!org) return jsonError("Organisation introuvable", 404);
  const verdict = await verifyScanChain(organisationId);
  return jsonOk(verdict);
}
