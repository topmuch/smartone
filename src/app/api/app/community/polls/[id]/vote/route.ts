import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../../access";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/community/polls/[id]/vote — voter par logement
 * Body : { optionIndex } — un vote par logement (le résident principal ou un membre du logement).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { optionIndex?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const optionIndex = Number(body.optionIndex);
  if (!Number.isInteger(optionIndex) || optionIndex < 0) return jsonError("Option invalide.");

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const sondage = await db.sondage.findUnique({ where: { id } });
  if (!sondage || sondage.residenceId !== membership.logement.residenceId) {
    return jsonError("Sondage introuvable dans votre résidence.", 404);
  }
  if (sondage.statut !== "OPEN") return jsonError("Ce sondage est clos.", 400);
  if (sondage.closesAt && sondage.closesAt < new Date()) return jsonError("Ce sondage a dépassé sa date de clôture.", 400);

  const options = JSON.parse(sondage.options) as string[];
  if (optionIndex >= options.length) return jsonError("Option invalide.");

  const existing = await db.sondageVote.findUnique({
    where: { sondageId_logementId: { sondageId: id, logementId: membership.logementId } },
  });
  if (existing) {
    // Changement de vote autorisé tant que le sondage est ouvert
    await db.sondageVote.update({ where: { id: existing.id }, data: { optionIndex, userId: user.id } });
    return jsonOk({ ok: true, optionIndex, changed: true });
  }

  await db.sondageVote.create({
    data: { sondageId: id, optionIndex, userId: user.id, logementId: membership.logementId },
  });
  return jsonOk({ ok: true, optionIndex }, 201);
}
