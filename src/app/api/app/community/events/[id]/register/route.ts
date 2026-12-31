import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../../access";
import { generateInscriptionCode } from "@/lib/qr";
import { notifyUsers, allUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/community/events/[id]/register — inscription / désinscription 1 clic.
 * Body : { cancel?: boolean }
 * Inscription = QR d'entrée événement personnel (EVR-…) généré et retourné.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { cancel?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    // corps optionnel
  }

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const evenement = await db.evenement.findUnique({ where: { id } });
  if (!evenement || evenement.residenceId !== membership.logement.residenceId) {
    return jsonError("Événement introuvable dans votre résidence.", 404);
  }
  if (evenement.statut !== "ACTIVE") return jsonError("Cet événement a été annulé.", 400);

  const existing = await db.evenementInscription.findUnique({
    where: { evenementId_userId: { evenementId: id, userId: user.id } },
  });

  if (body.cancel) {
    if (!existing) return jsonError("Vous n'êtes pas inscrit à cet événement.", 400);
    await db.evenementInscription.delete({ where: { id: existing.id } });
    return jsonOk({ ok: true, registered: false });
  }

  if (existing) {
    return jsonOk({ ok: true, registered: true, qrCode: existing.qrCode, alreadyRegistered: true });
  }

  if (evenement.capacity != null) {
    const count = await db.evenementInscription.count({ where: { evenementId: id } });
    if (count >= evenement.capacity) {
      return jsonError(`Complet : ${evenement.capacity} places maximum pour cet événement.`, 409);
    }
  }

  const inscription = await db.evenementInscription.create({
    data: {
      evenementId: id,
      userId: user.id,
      logementId: membership.logementId,
      qrCode: generateInscriptionCode(),
    },
  });

  await notifyUsers({
    userIds: (await allUserIdsOfResidence(evenement.residenceId)).filter((uid) => uid !== user.id),
    title: `Nouveau participant : ${evenement.title}`,
    body: `${user.name} (${membership.logement.name}) s'est inscrit à « ${evenement.title} » le ${evenement.date}.`,
    type: "COMMUNITY",
  });

  return jsonOk({ ok: true, registered: true, qrCode: inscription.qrCode }, 201);
}
