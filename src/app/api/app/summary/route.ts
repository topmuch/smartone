import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { presenceOfMembers } from "@/lib/scan";
import { currentDutyPeriod, pickDutyPharmacy } from "@/app/app/duty-pharmacy";
import { resolveResidentMemberships } from "../access";

/** GET /api/app/summary — résumé léger pour rafraîchir l'accueil (présence, non-lues, pharmacie de garde, annonces). */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships[0];
  if (!membership) {
    return jsonError("Aucun logement rattaché à votre compte.", 403);
  }
  const logement = membership.logement;

  const [presence, unreadCount, announcements, pharmacies] = await Promise.all([
    presenceOfMembers(logement.id),
    db.notification.count({ where: { userId: user.id, read: false } }),
    db.announcement.findMany({
      where: { residenceId: logement.residenceId },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 2,
    }),
    db.service.findMany({ where: { category: "PHARMACY" }, orderBy: [{ distanceKm: "asc" }] }),
  ]);

  const duty = pickDutyPharmacy(pharmacies);

  return jsonOk({
    logement: { id: logement.id, name: logement.name, absenceActive: logement.absenceActive },
    residence: { id: logement.residence.id, name: logement.residence.name },
    presence,
    unreadCount,
    period: currentDutyPeriod(),
    dutyPharmacy: duty
      ? {
          id: duty.id,
          name: duty.name,
          phone: duty.phone,
          zone: duty.zone,
          distanceKm: duty.distanceKm,
          dutyPeriod: duty.dutyPeriod,
        }
      : null,
    announcements: announcements.map((a) => ({
      id: a.id,
      title: a.title,
      content: a.content,
      pinned: a.pinned,
      createdAt: a.createdAt.toISOString(),
    })),
  });
}
