import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { membershipOfUserInLogement } from "../../access";
import { requireResidentModule } from "@/core/modules";

type RouteContext = { params: Promise<{ invitationId: string }> };

async function loadOwnedInvitation(invitationId: string, userId: string) {
  const invitation = await db.invitation.findUnique({
    where: { id: invitationId },
    include: { logement: { include: { residence: true } } },
  });
  if (!invitation) return { invitation: null, membership: null } as const;
  const membership = await membershipOfUserInLogement(userId, invitation.logementId);
  if (!membership) return { invitation: null, membership: null } as const;
  return { invitation, membership } as const;
}

/**
 * PATCH /api/app/invitations/[invitationId]
 * Actions : « revoke » (révoquer l'accès), « extend » ({ hours } — prolonger la
 * fenêtre de fin sans recréer le QR), « reinviter » (lecture seule : renvoie les
 * champs à recopier — l'appel client recrée ensuite une NOUVELLE invitation).
 */
export async function PATCH(request: Request, ctx: RouteContext) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;

  const { invitationId } = await ctx.params;
  const { invitation } = await loadOwnedInvitation(invitationId, user.id);
  if (!invitation) {
    return jsonError("Invitation introuvable dans vos logements.", 404);
  }

  let body: { action?: string; hours?: number };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  if (body.action === "revoke") {
    if (invitation.status !== "ACTIVE") {
      return jsonError("Seule une invitation active peut être révoquée.");
    }
    const updated = await db.invitation.update({
      where: { id: invitation.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    // Journal infalsifiable : révocation par le résident (le scan refusé qui suivra
    // affichera « ❌ QR révoqué par le résident » et sera journalisé à son tour).
    await journalCiteEvent({
      residenceId: invitation.logement.residenceId, residenceName: invitation.logement.residence.name,
      direction: "EVENT", sujetType: "INVITE", sujetId: invitation.id, personName: invitation.guestName,
      scannerUserId: user.id, scannerName: user.name, method: "SYSTEM",
      result: "ACCEPTED", reason: CITE_EVENT_REASONS.REVOCATION,
    });
    return jsonOk({
      ok: true,
      invitation: { id: updated.id, status: updated.status, guestName: updated.guestName },
    });
  }

  if (body.action === "extend") {
    if (invitation.status === "REVOKED") {
      return jsonError("Cette invitation est révoquée — réinvitez-la plutôt.");
    }
    const hoursRaw = Math.trunc(Number(body.hours ?? 1));
    const hours = Number.isFinite(hoursRaw) ? Math.min(12, Math.max(1, hoursRaw)) : 1;
    // Base de calcul : la fin actuelle — mais si la fenêtre est déjà passée,
    // on repart de maintenant (prolonger = rendre utilisable maintenant).
    const base = invitation.endAt > new Date() ? invitation.endAt : new Date();
    const endAt = new Date(base.getTime() + hours * 60 * 60 * 1000);
    const updated = await db.invitation.update({
      where: { id: invitation.id },
      data: { endAt, status: invitation.status === "EXPIRED" ? "ACTIVE" : invitation.status },
    });
    await journalCiteEvent({
      residenceId: invitation.logement.residenceId, residenceName: invitation.logement.residence.name,
      direction: "EVENT", sujetType: "INVITE", sujetId: invitation.id, personName: invitation.guestName,
      scannerUserId: user.id, scannerName: user.name, method: "SYSTEM",
      result: "ACCEPTED", reason: CITE_EVENT_REASONS.PROLONGATION,
    });
    return jsonOk({
      ok: true,
      invitation: { id: updated.id, status: updated.status, guestName: updated.guestName, endAt: updated.endAt.toISOString() },
    });
  }

  return jsonError("Action non reconnue.");
}

/** DELETE — supprime une invitation JAMAIS utilisée (aucun scan) : l'historique
 *  réel (utilisée / expirée / révoquée) reste dans le journal infalsifiable. */
export async function DELETE(_request: Request, ctx: RouteContext) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "invitations");
  if (moduleError) return moduleError;

  const { invitationId } = await ctx.params;
  const { invitation } = await loadOwnedInvitation(invitationId, user.id);
  if (!invitation) {
    return jsonError("Invitation introuvable dans vos logements.", 404);
  }
  if (invitation.usedCount > 0 || invitation.entryAt || invitation.exitAt) {
    return jsonError("Impossible de supprimer : cette invitation a déjà été utilisée — elle reste dans le journal.");
  }
  if (invitation.status === "REVOKED") {
    return jsonError("Une invitation révoquée est conservée comme historique — elle ne peut pas être supprimée.");
  }

  await db.invitation.delete({ where: { id: invitation.id } });

  return jsonOk({ ok: true, deletedId: invitation.id });
}
