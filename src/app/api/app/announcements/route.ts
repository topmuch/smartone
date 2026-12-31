import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/announcements — annonces de la résidence du résident (épinglées d'abord). */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "annonces");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships[0];
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }

  const announcements = await db.announcement.findMany({
    where: { residenceId: membership.logement.residenceId },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 60,
  });
  return jsonOk({ announcements });
}
