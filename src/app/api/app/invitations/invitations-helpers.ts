// ─────────────────────────────────────────────────────────────
// HELPERS partagés invitations Smart Cité — sérialisation, code de
// secours unique, envoi WhatsApp au visiteur. Utilisés par la création
// simple (/api/app/invitations) et les lots (/api/app/invitations/batch).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { generateCodeSecours } from "@/lib/qr";
import { buildInvitationWhatsAppMessage } from "@/lib/invitation-messages";
import { sendWhatsApp, isWhatsAppConfigured } from "@/lib/whatsapp";
import type { Prisma } from "@prisma/client";

export type InvitationPrisma = Awaited<ReturnType<typeof db.invitation.create>>;

/** Code de secours à 6 chiffres. */
export function newCodeSecours(): string {
  return generateCodeSecours();
}

/** Crée une invitation avec un code de secours unique (retry en cas de collision
 *  improbable sur les 6 chiffres). */
export async function createInvitationAvecSecours(
  args: { data: Omit<Prisma.InvitationUncheckedCreateInput, "codeSecours"> }
): Promise<InvitationPrisma> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.invitation.create({ data: { ...args.data, codeSecours: newCodeSecours() } });
    } catch (e) {
      const code = typeof e === "object" && e && "code" in e ? String((e as { code?: string }).code) : "";
      if (code !== "P2002" || attempt === 4) throw e;
    }
  }
  throw new Error("inatteignable");
}

/** Sérialisation complète d'une invitation pour les écrans résident. */
export function serializeInvitation(inv: {
  id: string;
  logementId: string;
  guestName: string;
  phone: string | null;
  qrCode: string;
  codeSecours: string | null;
  type: string;
  startAt: Date;
  endAt: Date;
  maxUses: number;
  usedCount: number;
  status: string;
  plate: string | null;
  persons: number;
  vehicleAccess: boolean;
  entryAt: Date | null;
  exitAt: Date | null;
  revokedAt: Date | null;
  batchId: string | null;
  batchLabel: string | null;
  whatsappStatus: string | null;
  whatsappSentAt: Date | null;
  note: string | null;
  createdAt: Date;
}) {
  return {
    id: inv.id,
    logementId: inv.logementId,
    guestName: inv.guestName,
    phone: inv.phone,
    qrCode: inv.qrCode,
    codeSecours: inv.codeSecours,
    type: inv.type,
    startAt: inv.startAt.toISOString(),
    endAt: inv.endAt.toISOString(),
    maxUses: inv.maxUses,
    usedCount: inv.usedCount,
    status: inv.status,
    plate: inv.plate,
    persons: inv.persons,
    vehicleAccess: inv.vehicleAccess,
    entryAt: inv.entryAt?.toISOString() ?? null,
    exitAt: inv.exitAt?.toISOString() ?? null,
    revokedAt: inv.revokedAt?.toISOString() ?? null,
    batchId: inv.batchId,
    batchLabel: inv.batchLabel,
    whatsappStatus: inv.whatsappStatus,
    whatsappSentAt: inv.whatsappSentAt?.toISOString() ?? null,
    note: inv.note,
    createdAt: inv.createdAt.toISOString(),
  };
}

/** Construit le message WhatsApp du visiteur + le lien wa.me, puis tente
 *  l'envoi réel (best effort : l'invitation reste créée si Twilio échoue). */
export async function envoyerWhatsApp(
  inv: { guestName: string; startAt: Date; endAt: Date; qrCode: string; codeSecours: string | null },
  phone: string | null,
  ctx: { hostName: string; logementName: string; residenceName: string; origin: string }
): Promise<{ message: string; status: "SENT" | "FAILED" | "SKIPPED" | "NONE"; waMe: string | null }> {
  const message = buildInvitationWhatsAppMessage({
    guestName: inv.guestName,
    hostName: ctx.hostName,
    logementName: ctx.logementName,
    residenceName: ctx.residenceName,
    startAt: inv.startAt,
    endAt: inv.endAt,
    qrCode: inv.qrCode,
    codeSecours: inv.codeSecours,
    origin: ctx.origin,
  });
  if (!phone) return { message, status: "NONE", waMe: null };
  const waMe = `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
  if (!isWhatsAppConfigured()) {
    return { message, status: "SKIPPED", waMe };
  }
  const res = await sendWhatsApp(phone, message);
  return { message, status: res.ok ? "SENT" : "FAILED", waMe };
}

/** Pose le statut WhatsApp sur une invitation après envoi. */
export async function marquerWhatsApp(id: string, status: "SENT" | "FAILED" | "SKIPPED" | "NONE") {
  await db.invitation.update({
    where: { id },
    data: { whatsappStatus: status, ...(status === "SENT" ? { whatsappSentAt: new Date() } : {}) },
  });
}
