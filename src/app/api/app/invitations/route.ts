import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateInvitationCode } from "@/lib/qr";
import { normalizeGuestPhone } from "@/lib/invitation-messages";
import {
  DELIVERY_QR_MINUTES,
  DELIVERY_WINDOW_MAX_MINUTES,
  INVITATION_TYPES,
} from "@/lib/constants";
import { notifyUsers, syndicUserIdsOfResidence } from "@/lib/notify";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { normalizeName } from "@/lib/utils";
import { resolveResidentMemberships, type MembershipWithLogement } from "../access";
import { requireResidentModule } from "@/core/modules";
import {
  createInvitationAvecSecours,
  serializeInvitation,
  envoyerWhatsApp,
  marquerWhatsApp,
} from "./invitations-helpers";

const INVITATION_TYPE_VALUES: string[] = Object.values(INVITATION_TYPES);

/** GET /api/app/invitations — invitations de tous les logements du résident (+ seuil résidence). */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const invitations = await db.invitation.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { include: { residence: true } } },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  const seuil = invitations[0]?.logement.residence.seuilInvites ?? 20;

  return jsonOk({
    invitations: invitations.map((inv) => ({
      ...serializeInvitation(inv),
      logementName: inv.logement.name,
      residenceName: inv.logement.residence.name,
    })),
    seuil,
  });
}
type BatchGuestInput = { name?: unknown; phone?: unknown };

/** POST /api/app/invitations — QR invité / famille / livreur / technicien, ou lot d'événement (Mode A rapide / Mode B nominatif). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  let body: {
    type?: string;
    guestName?: string;
    date?: string;
    timeStart?: string;
    timeEnd?: string;
    phone?: string;
    plate?: string;
    persons?: number;
    vehicleAccess?: boolean;
    note?: string;
    batch?: boolean;
    mode?: string;
    batchCount?: number;
    prefix?: string;
    guests?: BatchGuestInput[];
    vehicles?: number;
    logementId?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const membership = pickMembership(memberships, body.logementId);
  if (!membership) {
    return jsonError("Vous n'êtes pas rattaché à ce logement.", 403);
  }
  const logement = membership.logement;
  const origin = new URL(request.url).origin;
  const residenceName = logement.residence.name;
  const logementName = logement.name;
  const hostName = user.name;

  const type = body.type ?? INVITATION_TYPES.GUEST;
  if (!INVITATION_TYPE_VALUES.includes(type)) {
    return jsonError("Type d'invitation invalide.");
  }

  // ── Principe « une seule source de vérité » (point 1) ──
  // Le personnel déclaré a une carte QR PERMANENTE dans « Mon personnel » :
  // il ne se retrouve jamais dans les invitations ponctuelles.
  const guestNomSaisi = (body.guestName ?? "").trim();
  if (guestNomSaisi.length >= 2 && type !== INVITATION_TYPES.DELIVERY) {
    const staffResidence = await db.staffMember.findMany({
      where: { residenceId: logement.residence.id },
      select: { name: true },
    });
    const matchStaff = staffResidence.find((s) => normalizeName(s.name) === normalizeName(guestNomSaisi));
    if (matchStaff) {
      return jsonError(
        `${matchStaff.name} fait déjà partie de votre personnel — il/elle possède déjà une carte QR permanente dans « Mon personnel » (jours et horaires autorisés). Ne créez pas d'invitation ponctuelle.`,
        400,
      );
    }
  }

  // Champs optionnels communs : plaque, nombre de personnes, véhicule, note.
  const plate = typeof body.plate === "string" ? body.plate.trim().slice(0, 30) || null : null;
  const personsRaw = Math.trunc(Number(body.persons ?? 1));
  const persons = Number.isFinite(personsRaw) ? Math.min(50, Math.max(1, personsRaw)) : 1;
  const vehicleAccess = Boolean(body.vehicleAccess) || Boolean(plate); // point 9 : une plaque saisie active l'accès véhicule
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;
  const phone = typeof body.phone === "string" && body.phone.trim() ? normalizeGuestPhone(body.phone) : null;
  if (typeof body.phone === "string" && body.phone.trim() && !phone) {
    return jsonError("Numéro WhatsApp du visiteur invalide — format attendu : 77 123 45 67.");
  }

  // ── Validation de la fenêtre horaire ──
  const date = (body.date ?? "").trim();
  const timeStart = (body.timeStart ?? "").trim();
  const timeEnd = (body.timeEnd ?? "").trim();
  let startAt: Date | null = null;
  let endAt: Date | null = null;
  if (date && timeStart && timeEnd) {
    startAt = buildDate(date, timeStart);
    endAt = buildDate(date, timeEnd);
    if (!startAt || !endAt) return jsonError("Date ou horaire invalide.");
    if (endAt <= startAt) return jsonError("L'heure de fin doit être après l'heure de début.");
  }

  // ── QR livreur : fenêtre de 30 minutes MAXIMUM, accès limité à la porte ──
  // Sans fenêtre saisie : QR instantané de 15 minutes (comportement historique).
  if (type === INVITATION_TYPES.DELIVERY) {
    let delStart: Date;
    let delEnd: Date;
    if (startAt && endAt) {
      if (startAt.getTime() < Date.now() - 5 * 60 * 1000) {
        return jsonError("L'heure de début du livreur ne peut pas être dans le passé.");
      }
      // CAP 30 minutes : fenêtre demandée trop longue → ramenée au maximum.
      delEnd =
        endAt.getTime() - startAt.getTime() > DELIVERY_WINDOW_MAX_MINUTES * 60 * 1000
          ? new Date(startAt.getTime() + DELIVERY_WINDOW_MAX_MINUTES * 60 * 1000)
          : endAt;
      delStart = startAt;
    } else {
      delStart = new Date();
      delEnd = new Date(delStart.getTime() + DELIVERY_QR_MINUTES * 60 * 1000);
    }
    const created = await createInvitationAvecSecours({
      data: {
        logementId: membership.logementId,
        guestName: (body.guestName ?? "").trim() || "Livreur",
        phone,
        qrCode: generateInvitationCode(),
        type,
        startAt: delStart,
        endAt: delEnd,
        maxUses: 1,
        status: "ACTIVE",
        plate,
        persons,
        vehicleAccess,
        note: note ?? "QR livreur — accès limité à la porte",
      },
    });
    const wa = await envoyerWhatsApp(created, phone, { hostName, logementName, residenceName, origin });
    await marquerWhatsApp(created.id, wa.status);
    await journalCiteEvent({ residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: created.id, personName: created.guestName, scannerUserId: user.id, scannerName: user.name, method: "SYSTEM", result: "ACCEPTED", reason: CITE_EVENT_REASONS.INVITATION_CREEE });
    await journalCiteEvent({ residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: created.id, personName: created.guestName, scannerUserId: user.id, scannerName: user.name, method: "SYSTEM", result: wa.status === "SENT" ? "ACCEPTED" : "REFUSED", reason: wa.status === "SENT" ? CITE_EVENT_REASONS.WHATSAPP_ENVOYE : wa.status === "FAILED" ? CITE_EVENT_REASONS.WHATSAPP_ECHOUE : CITE_EVENT_REASONS.WHATSAPP_MANUEL });
    return jsonOk(
      { ok: true, invitations: [serializeInvitation(created)], whatsappMessage: wa.message, whatsappStatus: wa.status, waMe: wa.waMe },
      201,
    );
  }

  // ── Fenêtre obligatoire pour invité / famille / technicien / lot ──
  if (!startAt || !endAt) {
    return jsonError("Date, heure de début et heure de fin sont obligatoires.");
  }

  // ── Lot pour événement ──
  // Mode A « Lot rapide » : QR non nominatifs (Invité 1, Invité 2…).
  // Mode B « Liste nominative » : un QR personnel par invité + WhatsApp individuel.
  if (body.batch) {
    const mode = body.mode === "B" ? "B" : "A";
    const batchId = `LOT-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.toUpperCase();
    const batchLabel = `Événement du ${date}`;

    let guests: { name: string; phone: string | null }[] = [];
    if (mode === "B") {
      const raw = Array.isArray(body.guests) ? body.guests.slice(0, 100) : [];
      for (const g of raw) {
        const name = typeof g?.name === "string" ? g.name.trim() : "";
        if (!name) continue;
        const rawPhone = typeof g?.phone === "string" && g.phone.trim() ? normalizeGuestPhone(g.phone) : null;
        if (typeof g?.phone === "string" && g.phone.trim() && !rawPhone) {
          return jsonError(`Numéro WhatsApp invalide pour ${name} — format attendu : 77 123 45 67.`);
        }
        guests.push({ name, phone: rawPhone });
      }
      if (guests.length === 0) {
        return jsonError("Liste nominative vide — ajoutez au moins un invité (nom).");
      }
    } else {
      const requested = Math.trunc(Number(body.batchCount ?? 0));
      if (!Number.isFinite(requested) || requested < 2 || requested > 50) {
        return jsonError("Le nombre d'invités doit être compris entre 2 et 50.");
      }
      const prefix = (body.prefix ?? body.guestName ?? "").trim() || "Invité";
      guests = Array.from({ length: requested }, (_, i) => ({ name: `${prefix} ${i + 1}`, phone: null }));
    }

    const created = [];
    for (const g of guests) {
      created.push(
        await createInvitationAvecSecours({
          data: {
            logementId: membership.logementId,
            guestName: g.name,
            phone: g.phone,
            qrCode: generateInvitationCode(),
            type: INVITATION_TYPES.GUEST,
            startAt,
            endAt,
            maxUses: 1,
            status: "ACTIVE",
            batchId,
            batchLabel,
            note: note ?? (mode === "B" ? "Lot nominatif d'événement" : "QR non nominatif — lot d'événement"),
          },
        }),
      );
    }

    // Journal infalsifiable : création du lot (un événement par lot, arrivée/sortie
    // de chaque invité journalisée au scan par la guérite).
    await journalCiteEvent({
      residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: batchId,
      personName: `Lot « ${batchLabel} » — ${created.length} QR`, scannerUserId: user.id, scannerName: user.name,
      method: "SYSTEM", result: "ACCEPTED",
      reason: mode === "B" ? "Création du lot nominatif d'événement" : "Création du lot rapide (QR non nominatifs)",
    });

    // Messages WhatsApp individuels (Mode B) — best effort, jamais bloquant.
    const whatsappResults: { guestName: string; status: string; message: string; waMe: string | null }[] = [];
    for (const inv of created) {
      const wa = await envoyerWhatsApp(inv, inv.phone, { hostName, logementName, residenceName, origin });
      if (inv.phone) await marquerWhatsApp(inv.id, wa.status);
      whatsappResults.push({ guestName: inv.guestName, status: wa.status, message: wa.message, waMe: wa.waMe });
    }

    // ── Seuil de la résidence : événement à gros effectif → alerte syndic ──
    const nbInvites = created.length;
    const nbVehicules = Math.max(0, Math.trunc(Number(body.vehicles ?? 0)));
    const syndicAlerte = nbInvites > logement.residence.seuilInvites;
    if (syndicAlerte) {
      await notifierSyndic(logement.residence.id, {
        titre: `Événement à gros effectif — ${nbInvites} invités`,
        corps:
          `${hostName} (${logementName}, ${residenceName}) organise ${batchLabel.toLowerCase()} ` +
          `de ${timeStart} à ${timeEnd} : ${nbInvites} invités` +
          (nbVehicules > 0 ? `, ${nbVehicules} véhicule(s) prévu(s)` : "") +
          ". Prévoyez les accès guérite.",
      });
    }

    return jsonOk(
      {
        ok: true,
        batchId,
        batchLabel,
        mode,
        invitations: created.map(serializeInvitation),
        whatsappResults,
        syndicAlerte,
      },
      201,
    );
  }

  // ── Invitation simple (invité / famille / technicien) ──
  const guestName = (body.guestName ?? "").trim();
  if (guestName.length < 2) {
    return jsonError("Indiquez le nom de l'invité (2 caractères minimum).");
  }
  const created = await createInvitationAvecSecours({
    data: {
      logementId: membership.logementId,
      guestName,
      phone,
      qrCode: generateInvitationCode(),
      type,
      startAt,
      endAt,
      maxUses: 1,
      status: "ACTIVE",
      plate,
      persons,
      vehicleAccess,
      note,
    },
  });
  const wa = await envoyerWhatsApp(created, phone, { hostName, logementName, residenceName, origin });
  await marquerWhatsApp(created.id, wa.status);
  await journalCiteEvent({ residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: created.id, personName: created.guestName, scannerUserId: user.id, scannerName: user.name, method: "SYSTEM", result: "ACCEPTED", reason: CITE_EVENT_REASONS.INVITATION_CREEE });
  await journalCiteEvent({ residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: created.id, personName: created.guestName, scannerUserId: user.id, scannerName: user.name, method: "SYSTEM", result: wa.status === "SENT" ? "ACCEPTED" : "REFUSED", reason: wa.status === "SENT" ? CITE_EVENT_REASONS.WHATSAPP_ENVOYE : wa.status === "FAILED" ? CITE_EVENT_REASONS.WHATSAPP_ECHOUE : CITE_EVENT_REASONS.WHATSAPP_MANUEL });
  return jsonOk(
    { ok: true, invitations: [serializeInvitation(created)], whatsappMessage: wa.message, whatsappStatus: wa.status, waMe: wa.waMe },
    201,
  );
}

async function notifierSyndic(residenceId: string, message: { titre: string; corps: string }) {
  const syndicIds = await syndicUserIdsOfResidence(residenceId);
  if (syndicIds.length === 0) return;
  await notifyUsers({ userIds: syndicIds, title: message.titre, body: message.corps, type: "INVITATION" });
}

function buildDate(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function pickMembership(memberships: MembershipWithLogement[], logementId?: string): MembershipWithLogement | null {
  if (logementId) {
    return memberships.find((m) => m.logementId === logementId) ?? null;
  }
  return memberships[0] ?? null;
}
