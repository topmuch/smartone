import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { normalizePhone } from "@/lib/utils";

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
      isVerified: true,
      createdAt: true,
      residence: { select: { id: true, name: true, neighborhood: true } },
    },
  });
  return jsonOk({ managers });
}

/** Nommer un syndic sur une résidence (création ou promotion d'un compte existant). */
export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  let body: { name?: string; phone?: string; residenceId?: string };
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

  const existing = await db.user.findUnique({ where: { phone } });
  if (existing) {
    if (existing.role === "SUPERADMIN") {
      return jsonError("Ce numéro appartient à un compte administrateur.", 409);
    }
    await db.user.update({
      where: { id: existing.id },
      data: { name, role: "MANAGER", residenceId, isVerified: true },
    });
    await notifyUsers({
      userIds: [existing.id],
      title: "Vous êtes maintenant syndic",
      body: `Vous êtes nommé syndic de la résidence ${residence.name}. Connectez-vous pour gérer vos logements, résidents et gardiens.`,
      type: "INFO",
    });
    return jsonOk({ ok: true, created: false });
  }

  const manager = await db.user.create({
    data: { phone, name, role: "MANAGER", residenceId, isVerified: true },
  });
  await notifyUsers({
    userIds: [manager.id],
    title: "Bienvenue chez SmartOne",
    body: `Votre compte syndic de la résidence ${residence.name} est prêt. Connectez-vous avec votre numéro et le code reçu par SMS.`,
    type: "INFO",
  });

  return jsonOk({ ok: true, created: true, id: manager.id }, 201);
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
