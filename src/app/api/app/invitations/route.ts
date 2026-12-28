import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateInvitationCode } from "@/lib/qr";
import { DELIVERY_QR_MINUTES, INVITATION_TYPES } from "@/lib/constants";
import { resolveResidentMemberships, type MembershipWithLogement } from "../access";

const INVITATION_TYPE_VALUES: string[] = Object.values(INVITATION_TYPES);

function serializeInvitation(inv: {
  id: string;
  logementId: string;
  guestName: string;
  qrCode: string;
  type: string;
  startAt: Date;
  endAt: Date;
  maxUses: number;
  usedCount: number;
  status: string;
  note: string | null;
  createdAt: Date;
}) {
  return {
    id: inv.id,
    logementId: inv.logementId,
    guestName: inv.guestName,
    qrCode: inv.qrCode,
    type: inv.type,
    startAt: inv.startAt.toISOString(),
    endAt: inv.endAt.toISOString(),
    maxUses: inv.maxUses,
    usedCount: inv.usedCount,
    status: inv.status,
    note: inv.note,
    createdAt: inv.createdAt.toISOString(),
  };
}

function buildDate(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** GET /api/app/invitations — invitations de tous les logements du résident. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const invitations = await db.invitation.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { include: { residence: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return jsonOk({
    invitations: invitations.map((inv) => ({
      ...serializeInvitation(inv),
      logementName: inv.logement.name,
      residenceName: inv.logement.residence.name,
    })),
  });
}

/** POST /api/app/invitations — QR invité / livreur / artisan, ou lot pour événement. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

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
    batch?: boolean;
    batchCount?: number;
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

  const type = body.type ?? INVITATION_TYPES.GUEST;
  if (!INVITATION_TYPE_VALUES.includes(type)) {
    return jsonError("Type d'invitation invalide.");
  }

  // ── QR livreur : 15 minutes, usage unique, aucun autre champ requis ──
  if (type === INVITATION_TYPES.DELIVERY) {
    const now = new Date();
    const endAt = new Date(now.getTime() + DELIVERY_QR_MINUTES * 60 * 1000);
    const created = await db.invitation.create({
      data: {
        logementId: membership.logementId,
        guestName: (body.guestName ?? "").trim() || "Livreur",
        qrCode: generateInvitationCode(),
        type,
        startAt: now,
        endAt,
        maxUses: 1,
        status: "ACTIVE",
        note: "QR livreur — usage unique",
      },
    });
    return jsonOk({ ok: true, invitations: [serializeInvitation(created)] }, 201);
  }

  // ── Validation de la fenêtre horaire (invité / artisan / lot) ──
  const date = (body.date ?? "").trim();
  const timeStart = (body.timeStart ?? "").trim();
  const timeEnd = (body.timeEnd ?? "").trim();
  if (!date || !timeStart || !timeEnd) {
    return jsonError("Date, heure de début et heure de fin sont obligatoires.");
  }
  const startAt = buildDate(date, timeStart);
  const endAt = buildDate(date, timeEnd);
  if (!startAt || !endAt) {
    return jsonError("Date ou horaire invalide.");
  }
  if (endAt <= startAt) {
    return jsonError("L'heure de fin doit être après l'heure de début.");
  }

  // ── Lot pour événement (2 à 50 QR, type GUEST) ──
  if (body.batch) {
    const requested = Math.trunc(Number(body.batchCount ?? 0));
    if (!Number.isFinite(requested) || requested < 2 || requested > 50) {
      return jsonError("Le nombre d'invités doit être compris entre 2 et 50.");
    }
    const prefix = (body.guestName ?? "").trim() || "Invité";
    const created = await Promise.all(
      Array.from({ length: requested }, (_, i) =>
        db.invitation.create({
          data: {
            logementId: membership.logementId,
            guestName: `${prefix} ${i + 1}`,
            qrCode: generateInvitationCode(),
            type: INVITATION_TYPES.GUEST,
            startAt,
            endAt,
            maxUses: 1,
            status: "ACTIVE",
            note: `Lot événement (${requested} QR)`,
          },
        })
      )
    );
    return jsonOk({ ok: true, invitations: created.map(serializeInvitation) }, 201);
  }

  // ── Invitation simple (invité / artisan) ──
  const guestName = (body.guestName ?? "").trim();
  if (guestName.length < 2) {
    return jsonError("Indiquez le nom de l'invité (2 caractères minimum).");
  }
  const created = await db.invitation.create({
    data: {
      logementId: membership.logementId,
      guestName,
      qrCode: generateInvitationCode(),
      type,
      startAt,
      endAt,
      maxUses: 1,
      status: "ACTIVE",
    },
  });
  return jsonOk({ ok: true, invitations: [serializeInvitation(created)] }, 201);
}

function pickMembership(memberships: MembershipWithLogement[], logementId?: string): MembershipWithLogement | null {
  if (logementId) {
    return memberships.find((m) => m.logementId === logementId) ?? null;
  }
  return memberships[0] ?? null;
}
