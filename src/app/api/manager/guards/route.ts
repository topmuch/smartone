import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { normalizePhone } from "@/lib/utils";

/** Liste des gardiens de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const guards = await db.user.findMany({
    where: { role: "GUARD", residenceId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, phone: true, isVerified: true, createdAt: true },
  });
  return jsonOk({ guards });
}

/** Créer un gardien (ou convertir un compte résident sans logement). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { name?: string; phone?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const rawPhone = body.phone?.trim();
  if (!name) return jsonError("Le nom du gardien est requis.");
  if (name.length > 80) return jsonError("Le nom est trop long (80 caractères max).");
  if (!rawPhone) return jsonError("Le numéro de téléphone est requis.");

  const phone = normalizePhone(rawPhone);
  if (phone.replace(/\D/g, "").length < 9) {
    return jsonError("Numéro de téléphone invalide.");
  }

  const existing = await db.user.findUnique({ where: { phone } });
  if (existing) {
    if (existing.role === "RESIDENT") {
      const memberships = await db.logementMember.count({ where: { userId: existing.id } });
      if (memberships > 0) {
        return jsonError("Ce numéro est déjà utilisé par un résident actif.", 409);
      }
      // Compte résident sans logement : conversion en gardien
      await db.user.update({
        where: { id: existing.id },
        data: { name, role: "GUARD", residenceId, isVerified: true },
      });
      return jsonOk({ ok: true, converted: true });
    }
    if (existing.role === "GUARD" && existing.residenceId === residenceId) {
      return jsonError("Ce numéro est déjà celui d'un gardien de votre résidence.", 409);
    }
    return jsonError("Téléphone déjà utilisé par un autre compte SmartOne.", 409);
  }

  const guard = await db.user.create({
    data: { phone, name, role: "GUARD", residenceId, isVerified: true },
  });
  return jsonOk({ ok: true, id: guard.id }, 201);
}

/** Activer / désactiver un gardien (bascule isVerified). */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { userId?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.userId || !body.action) return jsonError("Paramètres manquants.");
  if (body.action !== "activate" && body.action !== "deactivate") {
    return jsonError("Action inconnue.", 400);
  }

  const guard = await db.user.findUnique({ where: { id: body.userId } });
  if (!guard || guard.role !== "GUARD" || guard.residenceId !== residenceId) {
    return jsonError("Gardien introuvable dans votre résidence.", 404);
  }

  await db.user.update({
    where: { id: guard.id },
    data: { isVerified: body.action === "activate" },
  });
  return jsonOk({ ok: true, action: body.action });
}
