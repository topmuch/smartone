// ─────────────────────────────────────────────────────────────
// API syndic — seuil d'invités par événement de la résidence.
// Au-delà de ce seuil (défaut 20), un lot d'invitations déclenche
// automatiquement une notification au syndic (résident, villa, date,
// heures, nombre d'invités et de véhicules prévus).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

/** GET /api/manager/residence-seuil — seuil actuel de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);
  const residence = await db.residence.findUnique({
    where: { id: user.residenceId },
    select: { name: true, seuilInvites: true },
  });
  if (!residence) return jsonError("Résidence introuvable", 404);
  return jsonOk({ residenceName: residence.name, seuil: residence.seuilInvites });
}

/** PATCH /api/manager/residence-seuil — { seuil: number } (5 à 200). */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte syndic", 403);

  const body = (await request.json().catch(() => null)) as { seuil?: unknown } | null;
  const seuil = Math.trunc(Number(body?.seuil));
  if (!Number.isFinite(seuil) || seuil < 5 || seuil > 200) {
    return jsonError("Seuil invalide — choisissez une valeur entre 5 et 200.");
  }
  const updated = await db.residence.update({
    where: { id: user.residenceId },
    data: { seuilInvites: seuil },
    select: { name: true, seuilInvites: true },
  });
  return jsonOk({ ok: true, residenceName: updated.name, seuil: updated.seuilInvites });
}
