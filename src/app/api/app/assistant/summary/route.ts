import { jsonOk, requireApiUser } from "@/lib/api";
import { morningSummaryFor } from "@/lib/assistant";
import { db } from "@/lib/db";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/assistant/summary — résumé du matin réel : cours, factures, réservations, annonces. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "assistant");
  if (moduleError) return moduleError;

  const summary = await morningSummaryFor(user.id);
  const u = await db.user.findUnique({ where: { id: user.id }, select: { name: true } });

  return jsonOk({ summary, name: u?.name ?? "" });
}
