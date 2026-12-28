import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { computeManagerStats } from "@/app/manager/stats-lib";

/** Agrégats des 7 derniers jours pour la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const stats = await computeManagerStats(residenceId);
  return jsonOk(stats);
}
