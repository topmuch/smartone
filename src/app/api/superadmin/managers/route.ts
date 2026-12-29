import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { normalizePhone } from "@/lib/utils";
import { normalizeEmail } from "@/lib/passwords";
import { resolveOrCreateAccount } from "@/core/credentials";

/** Liste des syndics avec leur résidence. */
export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const managers = await db.user.findMany({
    where: { role: "MANAGER" },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      isVerified: true,
      createdAt: true,
      residence: { select: { id: true, name: true, neighborhood: true } },
    },
  });
  return jsonOk({ managers });
}

/**
 * Nommer un syndic sur une résidence (création ou promotion explicite d'un compte
 * existant). Le rôle global reste cité : un directeur d'école nommé syndic
 * conserve son accès école (MembreOrganisation) ET accède à /manager — la
 * connexion lui propose ses deux espaces (contextes étanches).
 */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; phone?: string; email?: string; residenceId?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const rawPhone = body.phone?.trim();
  const residenceId = body.residenceId;
  if (!name) return jsonError("Le nom est requis.");
  if (name.length > 80) return jsonError("Le nom est trop long (80 caractères max).");
  if (!rawPhone) return jsonError("Le numéro de téléphone est requis.");
  if (!residenceId) return jsonError("La résidence est requise.");

  const residence = await db.residence.findUnique({ where: { id: residenceId } });
  if (!residence) return jsonError("Résidence introuvable.", 404);

  const phone = normalizePhone(rawPhone);
  if (phone.replace(/\D/g, "").length < 9) {
    return jsonError("Numéro de téléphone invalide.");
  }
  const email = body.email?.trim() ? normalizeEmail(body.email.trim()) : null;
  if (body.email?.trim() && !email) {
    return jsonError("Adresse email invalide.");
  }

  // Identité : compte existant réutilisé (jamais de fusion silencieuse en cas
  // de conflit numéro/email), identifiants générés si le compte n'en a pas.
  const resolution = await resolveOrCreateAccount({
    name,
    phone,
    email,
    updateName: true,
  });
  if (!resolution.ok) {
    return jsonError(resolution.message, resolution.status);
  }
  if (resolution.user.role === "SUPERADMIN") {
    return jsonError("Ce compte appartient à un administrateur de la plateforme.", 409);
  }

  // Promotion syndic (rôle cité) — explicite, notifiée, réversible (PATCH).
  const manager = await db.user.update({
    where: { id: resolution.user.id },
    data: { role: "MANAGER", residenceId, isVerified: true },
  });
  await notifyUsers({
    userIds: [manager.id],
    title: resolution.created ? "Bienvenue chez SmartOne" : "Vous êtes maintenant syndic",
    body: `Vous êtes nommé syndic de la résidence ${residence.name}. Connectez-vous pour gérer vos logements, résidents et gardiens.`,
    type: "INFO",
  });

  return jsonOk(
    {
      ok: true,
      created: resolution.created,
      manager: { id: manager.id, name: manager.name, phone: manager.phone, email: manager.email },
      credentials: resolution.credentials,
    },
    201
  );
}

/** Retirer le rôle syndic : le compte redevient résident sans résidence. */
export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { userId?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.userId || body.action !== "unassign") return jsonError("Action inconnue.", 400);

  const manager = await db.user.findUnique({ where: { id: body.userId } });
  if (!manager || manager.role !== "MANAGER") {
    return jsonError("Gestionnaire introuvable.", 404);
  }

  await db.user.update({
    where: { id: manager.id },
    data: { role: "RESIDENT", residenceId: null },
  });

  await notifyUsers({
    userIds: [manager.id],
    title: "Rôle de syndic retiré",
    body: "Votre rôle de syndic a été retiré par l'administration. Votre compte est désormais un compte résident.",
    type: "INFO",
  });

  return jsonOk({ ok: true });
}
