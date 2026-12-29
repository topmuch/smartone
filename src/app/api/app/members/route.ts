import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { normalizePhone } from "@/lib/utils";
import { MEMBER_TYPE_LABELS, MEMBER_TYPES } from "@/lib/constants";
import { resolveOrCreateAccount } from "@/core/credentials";
import { resolvePrimaryMembership } from "../access";

const MEMBER_TYPE_VALUES: string[] = Object.values(MEMBER_TYPES);

/** POST /api/app/members — ajoute un membre au logement (résident principal uniquement). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const primary = await resolvePrimaryMembership(user.id);
  if (!primary) {
    return jsonError("Seul le résident principal peut ajouter des membres.", 403);
  }
  const logement = primary.logement;

  let body: { name?: string; phone?: string; type?: string; civility?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const name = (body.name ?? "").trim();
  const rawPhone = (body.phone ?? "").trim();
  const type = body.type ?? MEMBER_TYPES.CONJOINT;
  const civility = body.civility === "MME" || body.civility === "MR" ? body.civility : null;

  if (name.length < 2) {
    return jsonError("Indiquez le nom du membre (2 caractères minimum).");
  }
  const phone = normalizePhone(rawPhone);
  if (phone.replace(/\D/g, "").length < 9) {
    return jsonError("Numéro de téléphone invalide (ex. 77 123 45 67).");
  }
  if (!MEMBER_TYPE_VALUES.includes(type)) {
    return jsonError("Type de membre invalide.");
  }

  // Identité : compte existant réutilisé, sinon création avec identifiants
  // générés (email + mot de passe) que le résident principal transmet au membre.
  const resolution = await resolveOrCreateAccount({
    name,
    phone,
    isVerifiedOnCreate: false,
  });
  if (!resolution.ok) {
    return jsonError(resolution.message, resolution.status);
  }
  const target = resolution.user;
  if (resolution.created && civility) {
    await db.user.update({ where: { id: target.id }, data: { civility } });
  }

  const existing = await db.logementMember.findUnique({
    where: { userId_logementId: { userId: target.id, logementId: logement.id } },
  });
  if (existing) {
    return jsonError(`${target.name} fait déjà partie de ce logement.`, 409);
  }

  const membership = await db.logementMember.create({
    data: { userId: target.id, logementId: logement.id, type, isPrimary: false },
    include: { user: true },
  });

  await notifyUsers({
    userIds: [target.id],
    title: "Ajouté au logement",
    body: `Vous avez été ajouté à ${logement.name} (${logement.residence.name}) en tant que ${
      MEMBER_TYPE_LABELS[type] ?? "membre"
    }. Votre QR personnel est disponible dans votre espace SmartOne.`,
    type: "INVITATION",
  });

  return jsonOk({
    ok: true,
    member: {
      memberId: membership.id,
      userId: target.id,
      name: membership.user.name,
      phone: membership.user.phone,
      type: membership.type,
      isPrimary: membership.isPrimary,
    },
    // Identifiants générés (nouveau compte sans mot de passe) — à transmettre
    // au membre par WhatsApp. null si le compte existait déjà avec un mot de passe.
    credentials: resolution.credentials,
  });
}

/** DELETE /api/app/members?memberId=… — retire un membre du logement (sans supprimer son compte). */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const primary = await resolvePrimaryMembership(user.id);
  if (!primary) {
    return jsonError("Seul le résident principal peut retirer des membres.", 403);
  }

  const url = new URL(request.url);
  const memberId = url.searchParams.get("memberId");
  if (!memberId) {
    return jsonError("Identifiant du membre manquant.");
  }

  const membership = await db.logementMember.findUnique({
    where: { id: memberId },
    include: { user: true },
  });
  if (!membership || membership.logementId !== primary.logementId) {
    return jsonError("Membre introuvable dans votre logement.", 404);
  }
  if (membership.isPrimary) {
    return jsonError("Le résident principal ne peut pas être retiré.");
  }

  await db.logementMember.delete({ where: { id: membership.id } });

  return jsonOk({
    ok: true,
    removedName: membership.user.name,
    note: "Le compte SmartOne du membre est conservé.",
  });
}
