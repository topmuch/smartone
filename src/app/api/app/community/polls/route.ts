import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, allUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/community/polls — créer un sondage (SYNDIC uniquement)
 * { question, options: string[], closesAt? }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { question?: string; options?: string[]; closesAt?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const question = body.question?.trim();
  if (!question) return jsonError("Question requise.");
  const options = (body.options ?? []).map((o) => o.trim()).filter(Boolean);
  if (options.length < 2 || options.length > 6) return jsonError("Entre 2 et 6 options de vote.");

  const closesAt = body.closesAt ? new Date(body.closesAt) : null;

  const sondage = await db.sondage.create({
    data: {
      residenceId: user.residenceId,
      createdBy: user.id,
      question,
      options: JSON.stringify(options),
      closesAt: closesAt && !Number.isNaN(closesAt.getTime()) ? closesAt : null,
    },
  });

  await notifyUsers({
    userIds: (await allUserIdsOfResidence(user.residenceId)).filter((id) => id !== user.id),
    title: "Nouveau sondage du syndic",
    body: `${question} — options : ${options.join(" / ")}. Votez par logement dans l'onglet Communauté → Sondages.`,
    type: "COMMUNITY",
    push: true,
  });

  return jsonOk({ ok: true, id: sondage.id }, 201);
}

/** PATCH /api/app/community/polls — clore un sondage : { id } → notification du résultat au logement gagnant. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id) return jsonError("Sondage requis.");

  const sondage = await db.sondage.findUnique({ where: { id: body.id }, include: { votes: true } });
  if (!sondage || sondage.residenceId !== user.residenceId) return jsonError("Sondage introuvable.", 404);
  if (sondage.statut === "CLOSED") return jsonOk({ ok: true, alreadyClosed: true });

  const options = JSON.parse(sondage.options) as string[];
  const counts = options.map((_, idx) => sondage.votes.filter((v) => v.optionIndex === idx).length);
  const maxCount = Math.max(...counts, 0);
  const winners = options.filter((_, idx) => counts[idx] === maxCount && maxCount > 0);

  await db.sondage.update({ where: { id: sondage.id }, data: { statut: "CLOSED" } });
  await notifyUsers({
    userIds: await allUserIdsOfResidence(user.residenceId),
    title: "Résultat du sondage",
    body: maxCount === 0
      ? `« ${sondage.question} » est clos — aucun vote enregistré.`
      : `« ${sondage.question} » est clos. Résultat : ${winners.join(" / ")} avec ${maxCount} vote(s) sur ${sondage.votes.length}.`,
    type: "COMMUNITY",
  });

  return jsonOk({ ok: true, winners, counts });
}
