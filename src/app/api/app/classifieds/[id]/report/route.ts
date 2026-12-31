import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { notifyUsers } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

/** POST /api/app/classifieds/[id]/report — signaler une annonce au syndic. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "classifieds");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const classified = await db.classified.findUnique({ where: { id } });
  const residenceId = memberships[0]?.logement.residenceId;
  if (!classified || classified.residenceId !== residenceId) {
    return jsonError("Annonce introuvable.", 404);
  }

  const reporters: string[] = JSON.parse(classified.reportedBy || "[]");
  if (reporters.includes(user.id)) return jsonError("Vous avez déjà signalé cette annonce.");
  reporters.push(user.id);

  await db.classified.update({ where: { id }, data: { reportedBy: JSON.stringify(reporters) } });

  // Alerte directe au syndic dès le 1er signalement
  const managers = await db.user.findMany({
    where: { residenceId: classified.residenceId, role: "MANAGER" },
    select: { id: true },
  });
  await notifyUsers({
    userIds: managers.map((m) => m.id),
    title: "Annonce signalée",
    body: `« ${classified.titre} » a été signalée par un résident (${reporters.length} signalement${reporters.length > 1 ? "s" : ""}). Modérez-la depuis Annonces → Modération.`,
    type: "CLASSIFIED",
  });

  return jsonOk({ ok: true, reports: reporters.length });
}
