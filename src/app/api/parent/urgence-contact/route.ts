// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Autorisation caméléon (case à cocher explicite) :
// « En cas d'urgence après l'heure limite, afficher mon numéro et mon
// WhatsApp sur la carte de mon enfant ». PATCH { tuteurId, urgenceContact }.
// Défaut : décoché — le parent est invité à faire son choix.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const tuteurId = typeof body?.tuteurId === "string" ? body.tuteurId : null;
  const urgenceContact = body?.urgenceContact;
  if (!tuteurId || typeof urgenceContact !== "boolean") {
    return jsonError("tuteurId et urgenceContact (booléen) requis", 400);
  }
  // Seul le tuteur propriétaire (ou un directeur) peut modifier son autorisation.
  const tuteur = await db.tuteur.findUnique({ where: { id: tuteurId }, select: { id: true, userId: true, name: true } });
  if (!tuteur) return jsonError("Tuteur introuvable", 404);
  const membre = tuteur.userId === user.id ? true : false;
  if (!membre && user.role !== "SUPERADMIN") {
    // Un directeur peut-il ? Non : c'est le choix personnel du parent.
    return jsonError("Seul le parent concerné peut modifier cette autorisation", 403);
  }
  await db.tuteur.update({ where: { id: tuteurId }, data: { urgenceContact } });
  return jsonOk({ ok: true, urgenceContact });
}
