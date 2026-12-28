import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { getAuthorizedUser } from "@/lib/auth";
import { presenceOfMembers } from "@/lib/scan";

/**
 * QR Maison : un membre autorisé du logement voit qui est présent.
 * Le QR collé à la porte contient MAISON-XXXX ; seuls les membres du logement
 * (et le syndic de la résidence) obtiennent la réponse.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ code: string }> }) {
  const user = await getAuthorizedUser([]);
  if (!user) return jsonError("Non authentifié", 401);

  const { code } = await ctx.params;
  const logement = await db.logement.findUnique({
    where: { qrHouseCode: decodeURIComponent(code) },
    include: { residence: { select: { id: true, name: true, neighborhood: true } } },
  });
  if (!logement) return jsonError("QR Maison inconnu.", 404);

  const isStaff = (user.residenceId && user.residenceId === logement.residence.id) || user.role === "MANAGER" || user.role === "GUARD";
  if (!isStaff) {
    const membership = await db.logementMember.findFirst({
      where: { logementId: logement.id, userId: user.id },
    });
    if (!membership) {
      return jsonError("Vous n'êtes pas autorisé à consulter ce logement.", 403);
    }
  }

  const members = await presenceOfMembers(logement.id);
  return jsonOk({
    logement: {
      id: logement.id,
      name: logement.name,
      type: logement.type,
      absenceActive: logement.absenceActive,
      residence: logement.residence,
    },
    members,
  });
}
