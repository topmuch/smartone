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

  let body: { name?: string; phone?: string; type?: string; civility?: string; dateNaissance?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const name = (body.name ?? "").trim();
  const rawPhone = (body.phone ?? "").trim();
  const type = body.type ?? MEMBER_TYPES.CONJOINT;
  const civility = body.civility === "MME" || body.civility === "MR" ? body.civility : null;
  // Sécurité des enfants : date de naissance (règle de sortie accompagnée).
  const dateNaissance =
    typeof body.dateNaissance === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dateNaissance)
      ? new Date(`${body.dateNaissance}T00:00:00`)
      : null;
  if (typeof body.dateNaissance === "string" && body.dateNaissance && !dateNaissance) {
    return jsonError("Date de naissance invalide.");
  }
  if (dateNaissance && Number.isNaN(dateNaissance.getTime())) {
    return jsonError("Date de naissance invalide.");
  }
  if (dateNaissance && dateNaissance.getTime() > Date.now()) {
    return jsonError("La date de naissance ne peut pas être dans le futur.");
  }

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
    data: {
      userId: target.id,
      logementId: logement.id,
      type,
      isPrimary: false,
      ...(dateNaissance ? { dateNaissance } : {}),
    },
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

/** PATCH /api/app/members — met à jour la sortie seule d'un enfant
 *  (sécurité : sortie accompagnée) et sa date de naissance.
 *  Résident principal uniquement. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const primary = await resolvePrimaryMembership(user.id);
  if (!primary) {
    return jsonError("Seul le résident principal peut modifier les règles de sortie.", 403);
  }

  const body = (await request.json().catch(() => null)) as {
    memberId?: string;
    dateNaissance?: string | null;
    sortieSeuleAutorisee?: boolean;
  } | null;
  const memberId = typeof body?.memberId === "string" ? body.memberId : "";
  if (!memberId) return jsonError("Identifiant du membre manquant.");

  const membership = await db.logementMember.findUnique({ where: { id: memberId } });
  if (!membership || membership.logementId !== primary.logementId) {
    return jsonError("Membre introuvable dans votre logement.", 404);
  }

  const data: { dateNaissance?: Date | null; sortieSeuleAutorisee?: boolean } = {};
  if (body?.dateNaissance !== undefined) {
    if (body.dateNaissance === null || body.dateNaissance === "") {
      data.dateNaissance = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(body.dateNaissance)) {
      const d = new Date(`${body.dateNaissance}T00:00:00`);
      if (Number.isNaN(d.getTime()) || d.getTime() > Date.now()) {
        return jsonError("Date de naissance invalide.");
      }
      data.dateNaissance = d;
    } else {
      return jsonError("Date de naissance invalide (format AAAA-MM-JJ attendu).");
    }
  }
  if (typeof body?.sortieSeuleAutorisee === "boolean") {
    data.sortieSeuleAutorisee = body.sortieSeuleAutorisee;
  }
  if (Object.keys(data).length === 0) return jsonError("Aucune modification fournie.");

  await db.logementMember.update({ where: { id: memberId }, data });

  return jsonOk({
    ok: true,
    note: data.sortieSeuleAutorisee
      ? "Sortie seule AUTORISÉE pour ce membre — la guérite appliquera la nouvelle règle."
      : "Sortie seule BLOQUÉE pour ce membre — la guérite appliquera la nouvelle règle.",
  });
}
