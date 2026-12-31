// ─────────────────────────────────────────────────────────────
// API — LOT D'ÉVÉNEMENT (Smart Cité) : compteur d'arrivés en direct
// et actions sur un lot actif : Révoquer tout, Prolonger l'heure de
// fin (sans recréer les QR), Ajouter des invités (Mode A ou B).
// Réutilise les helpers standard (codes de secours, WhatsApp, seuil
// syndic) — aucune logique dupliquée.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateInvitationCode } from "@/lib/qr";
import { normalizeGuestPhone, buildInvitationWhatsAppMessage, waMeLink } from "@/lib/invitation-messages";
import { INVITATION_TYPES } from "@/lib/constants";
import { notifyUsers, syndicUserIdsOfResidence } from "@/lib/notify";
import { sendWhatsApp, isWhatsAppConfigured } from "@/lib/whatsapp";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { resolveResidentMemberships } from "../../access";
import { requireResidentModule } from "@/core/modules";
import {
  createInvitationAvecSecours,
  serializeInvitation,
} from "../invitations-helpers";

type InvitationAvecLogement = Prisma.InvitationGetPayload<{ include: { logement: { include: { residence: true } } } }>;

/** Récupère un lot + vérifie que TOUTES ses invitations appartiennent au résident. */
async function loadOwnedBatch(batchId: string, userId: string) {
  const invitations = await db.invitation.findMany({
    where: { batchId },
    include: { logement: { include: { residence: true } } },
    orderBy: { createdAt: "asc" },
  });
  if (invitations.length === 0) return { invitations: null, membership: null } as const;
  const memberships = await resolveResidentMemberships(userId);
  const logementIds = new Set(memberships.map((m) => m.logementId));
  if (!invitations.every((inv) => logementIds.has(inv.logementId))) {
    return { invitations: null, membership: null } as const;
  }
  return { invitations, membership: memberships[0] ?? null } as const;
}

function batchSummary(invitations: InvitationAvecLogement[]) {
  const first = invitations[0]!;
  const arrivals = invitations
    .filter((inv) => inv.entryAt)
    .map((inv) => ({
      id: inv.id,
      guestName: inv.guestName,
      entryAt: inv.entryAt!.toISOString(),
      exited: Boolean(inv.exitAt),
    }))
    .sort((a, b) => a.entryAt.localeCompare(b.entryAt));
  return {
    batchId: first.batchId,
    batchLabel: first.batchLabel,
    logementId: first.logementId,
    logementName: first.logement.name,
    residenceName: first.logement.residence.name,
    startAt: first.startAt.toISOString(),
    endAt: first.endAt.toISOString(),
    total: invitations.length,
    arrived: arrivals.length,
    arrivals,
    invitations: invitations.map(serializeInvitation),
    seuil: first.logement.residence.seuilInvites,
  };
}

/** GET /api/app/invitations/batch?batchId=… — compteur en direct + liste des arrivés. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;
  const batchId = new URL(request.url).searchParams.get("batchId");
  if (!batchId) return jsonError("batchId requis", 400);
  const { invitations } = await loadOwnedBatch(batchId, user.id);
  if (!invitations) return jsonError("Lot introuvable dans vos logements.", 404);
  return jsonOk({ batch: batchSummary(invitations) });
}

/** PATCH /api/app/invitations/batch — actions sur un lot : revoke_all | extend | add. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;

  let body: {
    batchId?: string;
    action?: string;
    timeEnd?: string; // "HH:MM" — nouvelle heure de fin (extend)
    mode?: string; // "A" | "B" — ajout d'invités
    batchCount?: number;
    prefix?: string;
    guests?: { name?: unknown; phone?: unknown }[];
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const batchId = (body.batchId ?? "").trim();
  if (!batchId) return jsonError("batchId requis", 400);
  const { invitations, membership } = await loadOwnedBatch(batchId, user.id);
  if (!invitations || !membership) return jsonError("Lot introuvable dans vos logements.", 404);
  const first = invitations[0]!;
  const logement = first.logement;
  const origin = new URL(request.url).origin;
  const residenceName = logement.residence.name;
  const logementName = logement.name;
  const hostName = user.name;

  // ── Révoquer tout le lot en 1 clic ──
  if (body.action === "revoke_all") {
    const res = await db.invitation.updateMany({
      where: { batchId, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    await journalCiteEvent({
      residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: batchId,
      personName: `Lot « ${first.batchLabel ?? "événement"} » — ${res.count} QR révoqués`, scannerUserId: user.id, scannerName: user.name,
      method: "SYSTEM", result: "ACCEPTED", reason: CITE_EVENT_REASONS.LOT_REVOCATION,
    });
    const updated = await db.invitation.findMany({ where: { batchId }, include: { logement: { include: { residence: true } } } });
    return jsonOk({ ok: true, revoked: res.count, batch: batchSummary(updated) });
  }

  // ── Prolonger l'heure de fin sans recréer les QR ──
  if (body.action === "extend") {
    const timeEnd = (body.timeEnd ?? "").trim();
    if (!/^\d{2}:\d{2}$/.test(timeEnd)) return jsonError("Nouvelle heure de fin invalide (HH:MM).");
    const dayIso = first.startAt.toISOString().slice(0, 10);
    let endAt = new Date(`${dayIso}T${timeEnd}:00`);
    if (Number.isNaN(endAt.getTime())) return jsonError("Nouvelle heure de fin invalide.");
    if (endAt.getTime() <= Date.now()) {
      // Heure déjà passée : +1h à partir de maintenant (fenêtre utile immédiatement).
      endAt = new Date(Date.now() + 60 * 60 * 1000);
    }
    await db.invitation.updateMany({
      where: { batchId, status: { not: "REVOKED" } },
      data: { endAt },
    });
    await journalCiteEvent({
      residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: batchId,
      personName: `Lot « ${first.batchLabel ?? "événement"} » — fin prolongée à ${timeEnd}`, scannerUserId: user.id, scannerName: user.name,
      method: "SYSTEM", result: "ACCEPTED", reason: CITE_EVENT_REASONS.LOT_PROLONGATION,
    });
    const updated = await db.invitation.findMany({ where: { batchId }, include: { logement: { include: { residence: true } } } });
    return jsonOk({ ok: true, endAt: endAt.toISOString(), batch: batchSummary(updated) });
  }

  // ── Ajouter des invités au lot existant (même fenêtre, même batchId) ──
  if (body.action === "add") {
    const mode = body.mode === "B" ? "B" : "A";

    let guests: { name: string; phone: string | null }[] = [];
    if (mode === "B") {
      const raw = Array.isArray(body.guests) ? body.guests.slice(0, 100) : [];
      for (const g of raw) {
        const name = typeof g?.name === "string" ? g.name.trim() : "";
        if (!name) continue;
        const phone = typeof g?.phone === "string" && g.phone.trim() ? normalizeGuestPhone(g.phone) : null;
        guests.push({ name, phone });
      }
      if (guests.length === 0) return jsonError("Liste nominative vide — ajoutez au moins un invité (nom).");
    } else {
      const requested = Math.trunc(Number(body.batchCount ?? 0));
      if (!Number.isFinite(requested) || requested < 1 || requested > 50) {
        return jsonError("Nombre d'invités à ajouter invalide (1–50).");
      }
      const prefix = (body.prefix ?? "").trim() || "Invité";
      const startIndex = invitations.length;
      guests = Array.from({ length: requested }, (_, i) => ({ name: `${prefix} ${startIndex + i + 1}`, phone: null }));
    }

    const created = [];
    const whatsappResults: { guestName: string; status: string; message: string; waMe: string | null }[] = [];
    for (const g of guests) {
      const inv = await createInvitationAvecSecours({
        data: {
          logementId: membership.logementId,
          guestName: g.name,
          phone: g.phone,
          qrCode: generateInvitationCode(),
          type: INVITATION_TYPES.GUEST,
          startAt: first.startAt,
          endAt: first.endAt,
          maxUses: 1,
          status: "ACTIVE",
          batchId,
          batchLabel: first.batchLabel,
          note: mode === "B" ? "Lot nominatif d'événement (ajout)" : "QR non nominatif — lot d'événement (ajout)",
        },
      });
      created.push(inv);
      const message = buildInvitationWhatsAppMessage({
        guestName: inv.guestName,
        hostName,
        logementName,
        residenceName,
        startAt: inv.startAt,
        endAt: inv.endAt,
        qrCode: inv.qrCode,
        codeSecours: inv.codeSecours,
        origin,
      });
      if (inv.phone) {
        const waMe = waMeLink(inv.phone, message);
        let status: string = "SKIPPED";
        if (isWhatsAppConfigured()) {
          const res = await sendWhatsApp(inv.phone, message);
          status = res.ok ? "SENT" : "FAILED";
        }
        await db.invitation.update({
          where: { id: inv.id },
          data: { whatsappStatus: status, ...(status === "SENT" ? { whatsappSentAt: new Date() } : {}) },
        });
        whatsappResults.push({ guestName: inv.guestName, status, message, waMe });
      } else {
        whatsappResults.push({ guestName: inv.guestName, status: "NONE", message, waMe: null });
      }
    }

    // Seuil syndic (total du lot après ajout).
    const total = invitations.length + created.length;
    await journalCiteEvent({
      residenceId: logement.residence.id, residenceName, direction: "EVENT", sujetType: "INVITE", sujetId: batchId,
      personName: `Lot « ${first.batchLabel ?? "événement"} » — ${created.length} invité(s) ajouté(s)`, scannerUserId: user.id, scannerName: user.name,
      method: "SYSTEM", result: "ACCEPTED", reason: CITE_EVENT_REASONS.LOT_AJOUT,
    });
    if (total > logement.residence.seuilInvites) {
      const syndicIds = await syndicUserIdsOfResidence(logement.residence.id);
      if (syndicIds.length > 0) {
        await notifyUsers({
          userIds: syndicIds,
          title: `Événement à gros effectif — ${total} invités`,
          body: `${hostName} (${logementName}, ${residenceName}) : lot « ${first.batchLabel ?? "événement"} » porté à ${total} invités.`,
          type: "INVITATION",
        });
      }
    }

    const updated = await db.invitation.findMany({ where: { batchId }, include: { logement: { include: { residence: true } } } });
    return jsonOk({ ok: true, added: created.length, whatsappResults, batch: batchSummary(updated) });
  }

  return jsonError("Action non reconnue.");
}
