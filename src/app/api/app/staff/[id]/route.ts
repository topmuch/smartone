import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { STAFF_TYPE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";
import { buildPdf, type PdfLine } from "@/lib/pdf";

/** PATCH /api/app/staff/[id] — modifier le planning ou désactiver le personnel. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: { assignments: true, owner: true },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  const residenceId = memberships[0]?.logement.residenceId;
  if (staff.residenceId !== residenceId) return jsonError("Personnel hors de votre résidence.", 403);
  const isOwner = staff.ownerLogementId in {} || logementIds.includes(staff.ownerLogementId);
  if (!isOwner) return jsonError("Seul le logement qui a déclaré ce personnel peut le modifier.", 403);

  let body: { active?: boolean; assignments?: { logementId: string; days?: number[]; startHour?: number; endHour?: number }[] };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (body.active !== undefined) {
    await db.staffMember.update({ where: { id }, data: { active: Boolean(body.active) } });
  }
  if (Array.isArray(body.assignments)) {
    for (const a of body.assignments) {
      if (!logementIds.includes(a.logementId)) continue;
      const existing = staff.assignments.find((x) => x.logementId === a.logementId);
      if (!existing) continue;
      await db.staffAssignment.update({
        where: { id: existing.id },
        data: {
          days: Array.isArray(a.days) && a.days.length ? a.days.filter((d) => d >= 1 && d <= 7).join(",") : existing.days,
          startHour: a.startHour !== undefined ? Math.max(0, Math.min(23, Number(a.startHour))) : existing.startHour,
          endHour: a.endHour !== undefined ? Math.max(1, Math.min(24, Number(a.endHour))) : existing.endHour,
        },
      });
    }
  }
  return jsonOk({ ok: true });
}

/** GET /api/app/staff/[id] — fiche détaillée + historique complet des horaires. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: {
      assignments: { include: { logement: { select: { id: true, name: true } } } },
      horaires: { include: { logement: { select: { name: true } } }, orderBy: { entree: "desc" }, take: 120 },
    },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  if (staff.residenceId !== memberships[0]?.logement.residenceId) return jsonError("Accès refusé.", 403);

  return jsonOk({
    staff: {
      id: staff.id,
      name: staff.name,
      phone: staff.phone,
      type: staff.type,
      qrCode: staff.qrCode,
      active: staff.active,
      assignments: staff.assignments.map((a) => ({
        id: a.id,
        logementId: a.logementId,
        logementName: a.logement.name,
        days: a.days.split(",").map(Number),
        startHour: a.startHour,
        endHour: a.endHour,
      })),
      horaires: staff.horaires.map((h) => ({
        id: h.id,
        entree: h.entree.toISOString(),
        sortie: h.sortie?.toISOString() ?? null,
        logementName: h.logement.name,
        alerte: JSON.parse(h.alerte || "[]") as string[],
      })),
    },
  });
}

/** DELETE /api/app/staff/[id] — supprimer le personnel et son historique. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const staff = await db.staffMember.findUnique({ where: { id } });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  if (!memberships.some((m) => m.logementId === staff.ownerLogementId)) {
    return jsonError("Seul le logement propriétaire peut supprimer ce personnel.", 403);
  }
  await db.staffMember.delete({ where: { id } });
  return jsonOk({ ok: true });
}

