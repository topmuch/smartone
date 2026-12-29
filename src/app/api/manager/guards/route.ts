import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { normalizePhone } from "@/lib/utils";
import { resolveOrCreateAccount } from "@/core/credentials";

/** Liste des gardiens de la résidence du syndic. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId;
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const guards = await db.user.findMany({
    where: { role: "GUARD", residenceId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, phone: true, email: true, isVerified: true, createdAt: true },
  });
  return jsonOk({ guards });
}

/**
 * Créer un gardien (ou convertir un compte résident sans logement).
 * Identifiants de connexion générés si le compte n'en a pas — retournés une
 * fois pour être partagés par WhatsApp/email.
 */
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

  const resolution = await resolveOrCreateAccount({ name, phone, updateName: true });
  if (!resolution.ok) {
    return jsonError(resolution.message, resolution.status);
  }
  const account = resolution.user;

  if (account.role === "SUPERADMIN" || account.role === "MANAGER") {
    return jsonError("Téléphone déjà utilisé par un compte administrateur.", 409);
  }
  if (account.role === "GUARD" && account.residenceId === residenceId) {
    return jsonError("Ce numéro est déjà celui d'un gardien de votre résidence.", 409);
  }
  if (account.role === "GUARD" && account.residenceId !== residenceId) {
    return jsonError("Téléphone déjà utilisé par un gardien d'une autre résidence.", 409);
  }
  if (account.role === "RESIDENT") {
    const memberships = await db.logementMember.count({ where: { userId: account.id } });
    if (memberships > 0) {
      return jsonError("Ce numéro est déjà utilisé par un résident actif.", 409);
    }
  }

  // Conversion / création : rôle cité gardien rattaché à la résidence.
  const guard = await db.user.update({
    where: { id: account.id },
    data: { role: "GUARD", residenceId, isVerified: true },
  });
  return jsonOk(
    {
      ok: true,
      id: guard.id,
      converted: !resolution.created,
      credentials: resolution.credentials,
    },
    201
  );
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
