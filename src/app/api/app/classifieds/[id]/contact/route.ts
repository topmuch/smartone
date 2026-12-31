import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { requireResidentModule } from "@/core/modules";

/**
 * GET /api/app/classifieds/[id]/contact — lien WhatsApp construit côté serveur.
 * Le numéro de l'annonceur ne s'affiche jamais dans l'interface : il est
 * uniquement contenu dans l'URL wa.me retournée au clic.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const classified = await db.classified.findUnique({
    where: { id },
    include: { author: { select: { name: true, phone: true } }, logement: { select: { name: true } } },
  });
  const residenceId = memberships[0]?.logement.residenceId;
  if (!classified || classified.residenceId !== residenceId) {
    return jsonError("Annonce introuvable.", 404);
  }

  const phone = classified.author.phone.replace(/[^\d]/g, "");
  const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(
    `Bonjour ${classified.author.name}, je vous contacte depuis SmartOne au sujet de votre annonce « ${classified.titre} » (${classified.logement.name}).`
  )}`;
  return jsonOk({ waUrl });
}
