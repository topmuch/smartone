import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { membershipOfUserInLogement } from "../../access";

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

/** PATCH /api/app/invitations/[invitationId] — { action: "revoke" } pour révoquer un QR actif. */
export async function PATCH(request: Request, ctx: RouteContext) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const { invitationId } = await ctx.params;
  const { invitation } = await loadOwnedInvitation(invitationId, user.id);
  if (!invitation) {
    return jsonError("Invitation introuvable dans vos logements.", 404);
  }

  let body: { action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (body.action !== "revoke") {
    return jsonError("Action non reconnue.");
  }
  if (invitation.status !== "ACTIVE") {
    return jsonError("Seule une invitation active peut être révoquée.");
  }

  const updated = await db.invitation.update({
    where: { id: invitation.id },
    data: { status: "REVOKED" },
  });

  return jsonOk({
    ok: true,
    invitation: {
      id: updated.id,
      status: updated.status,
      guestName: updated.guestName,
    },
  });
}

/** DELETE /api/app/invitations/[invitationId] — supprime une invitation jamais utilisée. */
export async function DELETE(_request: Request, ctx: RouteContext) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const { invitationId } = await ctx.params;
  const { invitation } = await loadOwnedInvitation(invitationId, user.id);
  if (!invitation) {
    return jsonError("Invitation introuvable dans vos logements.", 404);
  }
  if (invitation.usedCount > 0) {
    return jsonError("Impossible de supprimer : cette invitation a déjà été utilisée.");
  }

  await db.invitation.delete({ where: { id: invitation.id } });

  return jsonOk({ ok: true, deletedId: invitation.id });
}
