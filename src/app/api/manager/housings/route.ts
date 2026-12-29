import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateHouseCode } from "@/lib/qr";
import { normalizePhone } from "@/lib/utils";
import { generateReadablePassword, hashPassword, normalizeEmail } from "@/lib/passwords";
import { sendWhatsApp, isWhatsAppConfigured } from "@/lib/whatsapp";

const HOUSING_TYPES = ["VILLA", "APPARTEMENT"];
const CIVILITIES = ["MME", "MR"];

async function uniqueHouseCode(): Promise<string> {
  for (let i = 0; i < 25; i++) {
    const code = generateHouseCode();
    const exists = await db.logement.findUnique({ where: { qrHouseCode: code } });
    if (!exists) return code;
  }
  // Probabilité quasi nulle ; dernier recours avec horodatage
  return `MAISON-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

async function getResidenceId(userId: string): Promise<string | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { residenceId: true } });
  return user?.residenceId ?? null;
}

type OwnerInput = {
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  address?: string;
  civility?: string;
};

/** Crée ou rattache le compte du propriétaire et le lie au logement (accès principal). */
async function attachOwner(logementId: string, residenceId: string, owner: OwnerInput) {
  const ownerName = (owner.ownerName ?? "").trim();
  const phone = normalizePhone((owner.ownerPhone ?? "").trim());
  const email = owner.ownerEmail?.trim() ? normalizeEmail(owner.ownerEmail) : null;
  const civility = owner.civility && CIVILITIES.includes(owner.civility) ? owner.civility : null;

  if (ownerName.length < 2) return { error: jsonError("Indiquez le nom et le prénom du propriétaire ou locataire.", 400) };
  if (phone.replace(/\D/g, "").length < 9) {
    return { error: jsonError("Numéro de téléphone du propriétaire invalide (ex. 77 123 45 67).", 400) };
  }
  if (owner.ownerEmail?.trim() && !email) {
    return { error: jsonError("Adresse email du propriétaire invalide.", 400) };
  }

  const password = generateReadablePassword();

  let user = await db.user.findUnique({ where: { phone } });
  let passwordSet = false;
  if (!user) {
    if (email) {
      const emailTaken = await db.user.findUnique({ where: { email } });
      if (emailTaken) return { error: jsonError("Cet email est déjà utilisé par un autre compte SmartOne.", 409) };
    }
    user = await db.user.create({
      data: {
        phone,
        name: ownerName,
        email,
        civility,
        passwordHash: await hashPassword(password),
        role: "RESIDENT",
        isVerified: true,
      },
    });
    passwordSet = true;
  } else {
    // Compte existant (ex. créé par SMS) : on le complète et on lui donne les identifiants email.
    if (email && user.email && user.email !== email) {
      const emailTaken = await db.user.findUnique({ where: { email } });
      if (emailTaken && emailTaken.id !== user.id) {
        return { error: jsonError("Cet email est déjà utilisé par un autre compte SmartOne.", 409) };
      }
    }
    const patch: { name?: string; civility?: string; email?: string; passwordHash?: string; isVerified: boolean } = {
      isVerified: true,
    };
    if (email) patch.email = email;
    if (civility) patch.civility = civility;
    if (ownerName && ownerName !== user.name) patch.name = ownerName;
    if (!user.passwordHash) {
      patch.passwordHash = await hashPassword(password);
      passwordSet = true;
    }
    user = await db.user.update({ where: { id: user.id }, data: patch });
  }

  const existingMembership = await db.logementMember.findUnique({
    where: { userId_logementId: { userId: user.id, logementId } },
  });
  if (!existingMembership) {
    await db.logementMember.create({
      data: { userId: user.id, logementId, type: "RESIDENT", isPrimary: true },
    });
  } else if (!existingMembership.isPrimary) {
    await db.logementMember.update({ where: { id: existingMembership.id }, data: { isPrimary: true, type: "RESIDENT" } });
  }

  return { ok: true as const, user, password, passwordSet };
}

/** Message d'identifiants envoyé par WhatsApp (Twilio) si configuré. */
function credentialsWhatsAppBody(params: {
  ownerName: string;
  civility?: string | null;
  login: string;
  password: string;
  housingName: string;
}): string {
  const greeting = params.civility === "MME" ? "Madame" : params.civility === "MR" ? "Monsieur" : "";
  const who = [greeting, params.ownerName].filter(Boolean).join(" ");
  return [
    who ? `Bonjour ${who} !` : "Bonjour !",
    ``,
    `Vos identifiants SmartOne pour ${params.housingName} :`,
    `Identifiant : ${params.login}`,
    `Mot de passe : ${params.password}`,
    ``,
    `Connectez-vous sur https://smartone.qrtags.pro puis présentez votre QR personnel à la guérite.`,
  ].join("\n");
}

/** Créer un logement avec son propriétaire (compte + identifiants) et son QR Maison. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { name?: string; type?: string } & OwnerInput;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  if (!name) return jsonError("Le nom du logement est requis.");
  if (name.length > 80) return jsonError("Le nom du logement est trop long (80 caractères max).");
  const type = body.type && HOUSING_TYPES.includes(body.type) ? body.type : "VILLA";
  const address = body.address?.trim().slice(0, 190) || null;

  if (!body.ownerName?.trim() || !body.ownerPhone?.trim()) {
    return jsonError("Le nom et le téléphone du propriétaire (ou locataire) sont requis.");
  }

  const qrHouseCode = await uniqueHouseCode();
  const logement = await db.logement.create({
    data: { residenceId, name, type, qrHouseCode, address, ownerName: body.ownerName.trim().slice(0, 120), ownerPhone: null, ownerEmail: null },
  });

  const attached = await attachOwner(logement.id, residenceId, body);
  if ("error" in attached) {
    // Le logement vient d'être créé mais le propriétaire est invalide : on ne laisse pas un logement orphelin.
    await db.logement.delete({ where: { id: logement.id } }).catch(() => undefined);
    return attached.error;
  }

  const owner = attached.user;
  await db.logement.update({
    where: { id: logement.id },
    data: { ownerPhone: owner.phone, ownerEmail: owner.email },
  });

  // Identifiants transmis une seule fois au syndic pour partage WhatsApp / email.
  const login = owner.email ?? owner.phone;
  const whatsappSent =
    attached.passwordSet && isWhatsAppConfigured()
      ? (
          await sendWhatsApp(
            owner.phone,
            credentialsWhatsAppBody({
              ownerName: owner.name,
              civility: owner.civility,
              login,
              password: attached.password,
              housingName: logement.name,
            })
          )
        ).ok
      : false;

  return jsonOk(
    {
      ok: true,
      logement: { id: logement.id, name: logement.name },
      owner: { id: owner.id, name: owner.name, phone: owner.phone, email: owner.email, civility: owner.civility },
      credentials: {
        login,
        password: attached.passwordSet ? attached.password : null,
        passwordReset: attached.passwordSet,
        ownerName: owner.name,
        ownerPhone: owner.phone,
        ownerEmail: owner.email,
      },
      whatsappSent,
    },
    201
  );
}

/** Actions sur un logement : régénérer QR, suspendre/réactiver l'accès, changer le mot de passe, modifier les informations. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string; name?: string; type?: string; action?: string; suspended?: boolean } & OwnerInput;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id) return jsonError("Identifiant du logement manquant.");
  const logement = await db.logement.findUnique({ where: { id: body.id } });
  if (!logement || logement.residenceId !== residenceId) {
    return jsonError("Logement introuvable dans votre résidence.", 404);
  }

  if (body.action === "regenerate") {
    await db.logement.update({
      where: { id: logement.id },
      data: { qrHouseCode: await uniqueHouseCode() },
    });
    return jsonOk({ ok: true, action: "regenerate" });
  }

  if (body.action === "suspend") {
    const suspended = body.suspended !== false;
    await db.logement.update({ where: { id: logement.id }, data: { qrSuspended: suspended } });
    return jsonOk({ ok: true, action: "suspend", suspended });
  }

  if (body.action === "password") {
    // Nouveau mot de passe pour le compte du propriétaire principal.
    const primary = await db.logementMember.findFirst({
      where: { logementId: logement.id, isPrimary: true },
      include: { user: true },
    });
    if (!primary) return jsonError("Ce logement n'a pas encore de propriétaire rattaché.", 400);
    const password = generateReadablePassword();
    await db.user.update({
      where: { id: primary.userId },
      data: { passwordHash: await hashPassword(password) },
    });
    const login = primary.user.email ?? primary.user.phone;
    const whatsappSent = isWhatsAppConfigured()
      ? (
          await sendWhatsApp(
            primary.user.phone,
            credentialsWhatsAppBody({
              ownerName: primary.user.name,
              civility: primary.user.civility,
              login,
              password,
              housingName: logement.name,
            })
          )
        ).ok
      : false;
    return jsonOk({
      ok: true,
      credentials: {
        login,
        password,
        ownerName: primary.user.name,
        ownerPhone: primary.user.phone,
        ownerEmail: primary.user.email,
      },
      whatsappSent,
    });
  }

  if (body.action === "update") {
    const data: { name?: string; type?: string; address?: string | null; ownerName?: string; ownerPhone?: string; ownerEmail?: string | null } = {};
    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) return jsonError("Le nom du logement ne peut pas être vide.");
      if (name.length > 80) return jsonError("Le nom du logement est trop long (80 caractères max).");
      data.name = name;
    }
    if (body.type !== undefined && HOUSING_TYPES.includes(body.type)) data.type = body.type;
    if (body.address !== undefined) data.address = body.address.trim().slice(0, 190) || null;
    if (body.ownerName !== undefined) {
      const ownerName = body.ownerName.trim();
      if (ownerName.length < 2) return jsonError("Nom du propriétaire invalide.");
      data.ownerName = ownerName.slice(0, 120);
    }
    if (body.ownerPhone !== undefined) {
      const phone = normalizePhone(body.ownerPhone.trim());
      if (phone.replace(/\D/g, "").length < 9) return jsonError("Numéro de téléphone du propriétaire invalide.", 400);
      data.ownerPhone = phone;
    }
    if (body.ownerEmail !== undefined) {
      data.ownerEmail = body.ownerEmail.trim() ? normalizeEmail(body.ownerEmail) : null;
      if (body.ownerEmail.trim() && !data.ownerEmail) return jsonError("Adresse email du propriétaire invalide.", 400);
    }

    const updated = await db.logement.update({ where: { id: logement.id }, data });

    // Synchronisation du compte du propriétaire principal.
    const primary = await db.logementMember.findFirst({
      where: { logementId: logement.id, isPrimary: true },
      include: { user: true },
    });
    if (primary) {
      const userPatch: { name?: string; phone?: string; email?: string | null; civility?: string | null } = {};
      if (data.ownerName && data.ownerName !== primary.user.name) userPatch.name = data.ownerName;
      if (data.ownerPhone && data.ownerPhone !== primary.user.phone) {
        const phoneTaken = await db.user.findUnique({ where: { phone: data.ownerPhone } });
        if (phoneTaken && phoneTaken.id !== primary.userId) {
          return jsonError("Ce numéro de téléphone appartient déjà à un autre compte SmartOne.", 409);
        }
        userPatch.phone = data.ownerPhone;
      }
      if (body.ownerEmail !== undefined && data.ownerEmail !== primary.user.email) {
        if (data.ownerEmail) {
          const emailTaken = await db.user.findUnique({ where: { email: data.ownerEmail } });
          if (emailTaken && emailTaken.id !== primary.userId) {
            return jsonError("Cet email appartient déjà à un autre compte SmartOne.", 409);
          }
        }
        userPatch.email = data.ownerEmail;
      }
      if (body.civility !== undefined) {
        userPatch.civility = body.civility && CIVILITIES.includes(body.civility) ? body.civility : null;
      }
      if (Object.keys(userPatch).length > 0) {
        await db.user.update({ where: { id: primary.userId }, data: userPatch });
        if (userPatch.phone) await db.logement.update({ where: { id: logement.id }, data: { ownerPhone: userPatch.phone } });
        if (userPatch.email !== undefined) await db.logement.update({ where: { id: logement.id }, data: { ownerEmail: userPatch.email } });
        if (userPatch.name) await db.logement.update({ where: { id: logement.id }, data: { ownerName: userPatch.name } });
      }
    }

    return jsonOk({ ok: true, action: "update" });
  }

  // Sans action explicite : renommage simple (compatibilité).
  const name = body.name?.trim();
  if (!name) return jsonError("Le nouveau nom est requis.");
  if (name.length > 80) return jsonError("Le nom du logement est trop long (80 caractères max).");

  await db.logement.update({ where: { id: logement.id }, data: { name } });
  return jsonOk({ ok: true });
}

/** Supprimer un logement et toutes les données rattachées (accès, scans, factures, commandes…). */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant du logement manquant.");

  const logement = await db.logement.findUnique({ where: { id } });
  if (!logement || logement.residenceId !== residenceId) {
    return jsonError("Logement introuvable dans votre résidence.", 404);
  }

  const members = await db.logementMember.count({ where: { logementId: logement.id } });

  await db.$transaction(async (tx) => {
    // Personnel rattaché au logement (plannings, horaires puis membres du personnel)
    const staffIds = (await tx.staffMember.findMany({ where: { ownerLogementId: logement.id }, select: { id: true } })).map((s) => s.id);
    await tx.staffHoraire.deleteMany({ where: { logementId: logement.id } });
    await tx.staffAssignment.deleteMany({ where: { logementId: logement.id } });
    if (staffIds.length > 0) await tx.staffMember.deleteMany({ where: { id: { in: staffIds } } });

    // Réservations d'espaces + scans de réservation
    const reservationIds = (
      await tx.reservation.findMany({ where: { logementId: logement.id }, select: { id: true } })
    ).map((r) => r.id);
    if (reservationIds.length > 0) await tx.reservationScan.deleteMany({ where: { reservationId: { in: reservationIds } } });

    // Séjours + état des lieux (cascade), véhicules, sécurité, maison intelligente
    await tx.sejour.deleteMany({ where: { logementId: logement.id } });
    await tx.vehicule.deleteMany({ where: { logementId: logement.id } });
    await tx.securiteEvenement.deleteMany({ where: { logementId: logement.id } });
    await tx.maisonDevice.deleteMany({ where: { logementId: logement.id } });
    await tx.maisonEvenement.deleteMany({ where: { logementId: logement.id } });

    // Charges, commandes marketplace, cours, conciergerie
    await tx.facture.deleteMany({ where: { logementId: logement.id } });
    await tx.commande.deleteMany({ where: { logementId: logement.id } });
    await tx.commandeRecurrente.deleteMany({ where: { logementId: logement.id } });
    await tx.coursReservation.deleteMany({ where: { logementId: logement.id } });
    await tx.coursPack.deleteMany({ where: { logementId: logement.id } });
    await tx.conciergerieDemande.deleteMany({ where: { logementId: logement.id } });

    // Vie résidentielle : scans, invitations, achats, signalements, annonces classées, votes, inscriptions
    await tx.scan.deleteMany({ where: { logementId: logement.id } });
    await tx.invitation.deleteMany({ where: { logementId: logement.id } });
    await tx.shoppingItem.deleteMany({ where: { logementId: logement.id } });
    await tx.report.deleteMany({ where: { logementId: logement.id } });
    await tx.classified.deleteMany({ where: { logementId: logement.id } });
    await tx.sondageVote.deleteMany({ where: { logementId: logement.id } });
    await tx.evenementInscription.deleteMany({ where: { logementId: logement.id } });
    await tx.sosAlerte.deleteMany({ where: { logementId: logement.id } });
    await tx.reservation.deleteMany({ where: { logementId: logement.id } });
    await tx.logementMember.deleteMany({ where: { logementId: logement.id } });
    await tx.logement.delete({ where: { id: logement.id } });
  });

  return jsonOk({
    ok: true,
    detachedMembers: members,
    note: "Logement supprimé. Les comptes des membres sont conservés mais détachés.",
  });
}
