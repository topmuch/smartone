import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, primaryUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { resolvePrimaryMembership } from "../access";

/** POST /api/app/absence — active/désactive le Mode Absent du logement du résident principal. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const membership = await resolvePrimaryMembership(user.id);
  if (!membership) {
    return jsonError("Seul le résident principal peut gérer le Mode Absent.", 403);
  }
  const logement = membership.logement;

  let body: { active?: boolean; start?: string; end?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (typeof body.active !== "boolean") {
    return jsonError("État du Mode Absent manquant.");
  }

  let absenceStart: Date | null = null;
  let absenceEnd: Date | null = null;

  if (body.active) {
    absenceStart = body.start ? new Date(body.start) : new Date();
    if (Number.isNaN(absenceStart.getTime())) {
      return jsonError("Date de départ invalide.");
    }
    if (body.end) {
      absenceEnd = new Date(body.end);
      if (Number.isNaN(absenceEnd.getTime())) {
        return jsonError("Date de retour invalide.");
      }
      if (absenceEnd <= absenceStart) {
        return jsonError("La date de retour doit être après la date de départ.");
      }
    }
  }

  const updated = await db.logement.update({
    where: { id: logement.id },
    data: { absenceActive: body.active, absenceStart, absenceEnd },
  });

  // Activation réelle (état précédent inactif) : la guérite et le syndic sont prévenus.
  if (body.active && !logement.absenceActive) {
    const endText = absenceEnd
      ? ` jusqu'au ${absenceEnd.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`
      : " pour une durée indéterminée";
    await notifyUsers({
      userIds: [
        ...(await staffUserIdsOfResidence(logement.residenceId)),
        ...(await primaryUserIdsOfLogement(logement.id)),
      ],
      title: "Mode Absent activé",
      body: `${logement.name} (${logement.residence.name}) est signalé absent à partir de maintenant${endText}. Toute entrée détectée déclenchera une alerte sécurité.`,
      type: "SECURITY",
    });
  }

  return jsonOk({
    ok: true,
    absenceActive: updated.absenceActive,
    absenceStart: updated.absenceStart ? updated.absenceStart.toISOString() : null,
    absenceEnd: updated.absenceEnd ? updated.absenceEnd.toISOString() : null,
  });
}
