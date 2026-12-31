import { requireApiUser, jsonError, jsonOk } from "@/lib/api";
import { db } from "@/lib/db";
import type { GuardInvitationDto } from "@/app/guard/types";

/** GET /api/guard/expected — invitations de la résidence couvrant la journée en cours. */
export async function GET() {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte gardien", 403);

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const invitations = await db.invitation.findMany({
    where: {
      logement: { residenceId: user.residenceId },
      startAt: { lte: endOfToday },
      endAt: { gte: startOfToday },
    },
    include: { logement: { select: { name: true } } },
    orderBy: { startAt: "asc" },
  });

  const dtos: GuardInvitationDto[] = invitations.map((invitation) => ({
    id: invitation.id,
    guestName: invitation.guestName,
    type: invitation.type,
    status: invitation.status,
    startAt: invitation.startAt.toISOString(),
    endAt: invitation.endAt.toISOString(),
    note: invitation.note,
    maxUses: invitation.maxUses,
    usedCount: invitation.usedCount,
    plate: invitation.plate,
    persons: invitation.persons,
    vehicleAccess: invitation.vehicleAccess,
    entryAt: invitation.entryAt?.toISOString() ?? null,
    exitAt: invitation.exitAt?.toISOString() ?? null,
    batchId: invitation.batchId,
    codeSecours: invitation.codeSecours,
    logementName: invitation.logement.name,
  }));

  return jsonOk({ invitations: dtos });
}
