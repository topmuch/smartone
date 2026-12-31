import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireResidenceModule } from "@/core/modules";

/** GET /api/manager/community — sondages de la résidence du syndic (résultats par logement). */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "communaute");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const polls = await db.sondage.findMany({
    where: { residenceId: user.residenceId },
    orderBy: { createdAt: "desc" },
    include: { votes: { include: { logement: { select: { name: true } } } } },
  });

  return jsonOk({
    polls: polls.map((p) => {
      const options = JSON.parse(p.options) as string[];
      const counts = options.map((_, idx) => p.votes.filter((v) => v.optionIndex === idx).length);
      return {
        id: p.id,
        question: p.question,
        options,
        counts,
        totalVotes: p.votes.length,
        statut: p.statut,
        closesAt: p.closesAt?.toISOString() ?? null,
        voters: p.votes.map((v) => ({ logementName: v.logement.name, optionIndex: v.optionIndex })),
      };
    }),
  });
}
