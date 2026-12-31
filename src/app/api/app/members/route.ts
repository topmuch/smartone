import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireResidentModule } from "@/core/modules";
import { notifyUsers } from "@/lib/notify";
import { normalizePhone, normalizeName } from "@/lib/utils";
import { MEMBER_TYPE_LABELS, MEMBER_TYPES, STAFF_TYPES, STAFF_TYPE_LABELS } from "@/lib/constants";
import { resolveOrCreateAccount } from "@/core/credentials";
import { generateStaffCode } from "@/lib/qr";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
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

  let body: { name?: string; phone?: string; type?: string; civility?: string; dateNaissance?: string; staffRole?: string };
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
  // Principe « une seule source de vérité » : un membre de type PERSONNEL est
  // du PERSONNEL DE MAISON — sa carte permanente est créée automatiquement dans
  // « Mon personnel » (point 1 : Marème Sow dans Ma maison = Marème Sow dans
  // Mon personnel, avec UNE seule carte QR). Rôle obligatoire dans ce cas.
  const staffRole = body.staffRole?.trim();
  if (type === MEMBER_TYPES.PERSONNEL && (!staffRole || !(Object.values(STAFF_TYPES) as string[]).includes(staffRole))) {
    return jsonError("Indiquez le rôle du personnel (nounou, femme de ménage, chauffeur…).");
  }
  if (type === MEMBER_TYPES.PERSONNEL) {
    // Module « Personnel de maison » désactivé → pas de nouvelle carte personnel.
    const staffModuleError = await requireResidentModule(user.id, "personnel");
    if (staffModuleError) return staffModuleError;
    // Jamais deux cartes pour la même personne.
    const staffExistant = await db.staffMember.findMany({ where: { residenceId: logement.residenceId }, select: { name: true } });
    if (staffExistant.some((s) => normalizeName(s.name) === normalizeName(name))) {
      return jsonError(`${name} a déjà une carte permanente dans « Mon personnel » — une seule carte par personne.`, 409);
    }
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

  // ── Sync Mon personnel : le membre de type PERSONNEL obtient sa carte permanente ──
  let staffCardId: string | null = null;
  if (type === MEMBER_TYPES.PERSONNEL && staffRole) {
    try {
      const staffCard = await db.staffMember.create({
        data: {
          residenceId: logement.residenceId,
          ownerLogementId: logement.id,
          name: membership.user.name,
          phone: membership.user.phone,
          type: staffRole,
          qrCode: generateStaffCode(),
          assignments: {
            create: {
              logementId: logement.id,
              days: "1,2,3,4,5,6",
              startHour: 7,
              startMinute: 30,
              endHour: 18,
              endMinute: 30,
            },
          },
        },
      });
      staffCardId = staffCard.id;
      await journalCiteEvent({
        residenceId: logement.residenceId,
        residenceName: logement.residence.name,
        direction: "EVENT",
        sujetType: "STAFF",
        sujetId: staffCard.id,
        personName: membership.user.name,
        scannerUserId: user.id,
        scannerName: user.name,
        method: "SYSTEM",
        result: "ACCEPTED",
        reason: CITE_EVENT_REASONS.PERSONNEL_CREE,
      });
    } catch {
      // La carte pourra être créée depuis Mon personnel — l'ajout du membre ne bloque pas.
    }
  }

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
    staffCardId,
    staffCardNote:
      staffCardId
        ? `${membership.user.name} est aussi dans « Mon personnel » avec sa carte QR permanente (${STAFF_TYPE_LABELS[staffRole!] ?? staffRole}) — elle n'apparaît qu'une fois, pas dans les invitations.`
        : null,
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

  // Sync inverse : si une carte permanente du personnel porte le même nom dans
  // cette résidence, elle reste gérée depuis « Mon personnel » (suspendue/retirée
  // là-bas uniquement) — on prévient le résident plutôt que de supprimer en silence.
  const staffResidence = await db.staffMember.findMany({
    where: { residenceId: primary.logement.residenceId },
    select: { id: true, name: true },
  });
  const carteLien = staffResidence.find((s) => normalizeName(s.name) === normalizeName(membership.user.name)) ?? null;

  return jsonOk({
    ok: true,
    removedName: membership.user.name,
    note: "Le compte SmartOne du membre est conservé.",
    staffCardLinked: Boolean(carteLien),
    staffCardNote: carteLien
      ? "Une carte permanente existe dans « Mon personnel » pour cette personne — gérez-la (suspendre / retirer) depuis Mon personnel."
      : null,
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
