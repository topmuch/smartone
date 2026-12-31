import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { formatPhone } from "@/lib/utils";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/classifieds/[id] — détail d'une annonce (même résidence uniquement). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const myLogementIds = memberships.map((m) => m.logementId);

  const classified = await db.classified.findUnique({
    where: { id },
    include: { author: { select: { id: true, name: true, phone: true } }, logement: { select: { name: true } } },
  });
  const residenceId = memberships[0]?.logement.residenceId;
  if (!classified || classified.residenceId !== residenceId) {
    return jsonError("Annonce introuvable dans votre résidence.", 404);
  }

  void formatPhone;

  return jsonOk({
    classified: {
      id: classified.id,
      categorie: classified.categorie,
      titre: classified.titre,
      description: classified.description,
      prix: classified.prix,
      photos: JSON.parse(classified.photos) as string[],
      statut: classified.statut,
      createdAt: classified.createdAt.toISOString(),
      expiresAt: classified.expiresAt.toISOString(),
      renewedCount: classified.renewedCount,
      authorName: classified.author.name,
      logementName: classified.logement.name,
      mine: myLogementIds.includes(classified.logementId),
    },
  });
}

/** PATCH /api/app/classifieds/[id] — renouveler (1 fois), marquer vendu (auteur uniquement). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const memberships = await resolveResidentMemberships(user.id);
  const myLogementIds = memberships.map((m) => m.logementId);
  const classified = await db.classified.findUnique({ where: { id } });
  if (!classified || !myLogementIds.includes(classified.logementId)) {
    return jsonError("Seul l'auteur de l'annonce peut la modifier.", 404);
  }

  if (body.action === "renew") {
    if (classified.renewedCount >= 1) return jsonError("L'annonce a déjà été renouvelée une fois.");
    const expiresAt = new Date(Date.now() + 14 * 86_400_000);
    await db.classified.update({
      where: { id },
      data: { expiresAt, statut: "ACTIVE", renewedCount: { increment: 1 } },
    });
    return jsonOk({ ok: true, expiresAt: expiresAt.toISOString() });
  }

  if (body.action === "sold") {
    await db.classified.update({ where: { id }, data: { statut: "SOLD" } });
    return jsonOk({ ok: true });
  }

  return jsonError("Action inconnue (renew ou sold attendus).");
}

/** DELETE /api/app/classifieds/[id] — supprimer sa propre annonce, ou modération par le syndic. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT", "MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const myLogementIds = memberships.map((m) => m.logementId);
  const classified = await db.classified.findUnique({ where: { id } });
  if (!classified) return jsonError("Annonce introuvable.", 404);

  const isAuthor = user.role === "RESIDENT" && myLogementIds.includes(classified.logementId);
  const isManager = user.role === "MANAGER" && user.residenceId === classified.residenceId;
  if (!isAuthor && !isManager) return jsonError("Annonce introuvable.", 404);

  await db.classified.delete({ where: { id } });
  return jsonOk({ ok: true });
}
