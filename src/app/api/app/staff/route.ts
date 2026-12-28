import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { STAFF_TYPES } from "@/lib/constants";
import { generateStaffCode } from "@/lib/qr";
import { dateStr } from "@/lib/amenities";

function serializeHoraire(h: { id: string; entree: Date; sortie: Date | null; logementId: string; alerte: string }) {
  return {
    id: h.id,
    entree: h.entree.toISOString(),
    sortie: h.sortie?.toISOString() ?? null,
    logementId: h.logementId,
    alerte: JSON.parse(h.alerte || "[]") as string[],
  };
}

/** GET /api/app/staff — membres du personnel des logements du résident + temps de la semaine. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  if (logementIds.length === 0) return jsonOk({ staff: [], logements: [] });

  const logementsOptions = memberships.map((m) => ({
    id: m.logementId,
    name: m.logement.name,
    isPrimary: m.isPrimary,
  }));

  const staffMembers = await db.staffMember.findMany({
    where: {
      OR: [{ ownerLogementId: { in: logementIds } }, { assignments: { some: { logementId: { in: logementIds } } } }],
    },
    include: {
      assignments: { include: { logement: { select: { id: true, name: true } } } },
      horaires: { orderBy: { entree: "desc" }, take: 60 },
    },
    orderBy: { createdAt: "asc" },
  });

  const weekStart = new Date();
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  weekStart.setUTCHours(0, 0, 0, 0);

  return jsonOk({
    logements: logementsOptions,
    staff: staffMembers.map((s) => {
      const weekHoraires = s.horaires.filter((h) => h.entree >= weekStart);
      const weekMinutes = weekHoraires.reduce((acc, h) => {
        const end = h.sortie ? h.sortie.getTime() : Date.now();
        return acc + Math.max(0, end - h.entree.getTime()) / 60000;
      }, 0);
      const today = dateStr();
      const todayHoraires = s.horaires.filter((h) => h.entree.toISOString().slice(0, 10) === today);
      const last = todayHoraires[0];
      return {
        id: s.id,
        name: s.name,
        phone: s.phone,
        type: s.type,
        qrCode: s.qrCode,
        active: s.active,
        assignments: s.assignments.map((a) => ({
          id: a.id,
          logementId: a.logementId,
          logementName: a.logement.name,
          days: a.days.split(",").map(Number),
          startHour: a.startHour,
          endHour: a.endHour,
        })),
        todayArrival: last?.entree.toISOString() ?? null,
        todayDeparture: last?.sortie?.toISOString() ?? null,
        onSite: s.horaires.some((h) => h.entree.toISOString().slice(0, 10) === today && !h.sortie),
        weekMinutes: Math.round(weekMinutes),
        recentHoraires: s.horaires.slice(0, 12).map(serializeHoraire),
      };
    }),
  });
}

/** POST /api/app/staff — déclarer un membre du personnel (QR généré automatiquement). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  let body: {
    name?: string;
    phone?: string;
    type?: string;
    assignments?: { logementId?: string; days?: number[]; startHour?: number; endHour?: number }[];
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const type = body.type?.trim();
  if (!name || name.length > 80) return jsonError("Nom requis (80 caractères max).");
  if (!type || !(Object.values(STAFF_TYPES) as string[]).includes(type)) return jsonError("Type de personnel invalide.");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const logementIds = memberships.map((m) => m.logementId);

  const rawAssignments = Array.isArray(body.assignments) ? body.assignments : [];
  const validAssignments = rawAssignments
    .filter((a) => a.logementId && logementIds.includes(a.logementId))
    .slice(0, 5)
    .map((a) => ({
      logementId: a.logementId as string,
      days: Array.isArray(a.days) && a.days.length ? a.days.filter((d) => d >= 1 && d <= 7) : [1, 2, 3, 4, 5],
      startHour: Math.max(0, Math.min(23, Number(a.startHour ?? 8))),
      endHour: Math.max(1, Math.min(24, Number(a.endHour ?? 18))),
    }));
  if (validAssignments.length === 0) {
    return jsonError("Rattachez le personnel à au moins un de vos logements avec un planning.");
  }

  const firstAssignment = validAssignments[0]!;
  const staff = await db.staffMember.create({
    data: {
      residenceId: memberships[0]!.logement.residenceId,
      ownerLogementId: firstAssignment.logementId,
      name,
      phone: body.phone?.trim() || null,
      type,
      qrCode: generateStaffCode(),
      assignments: {
        create: validAssignments.map((a) => ({
          logementId: a.logementId,
          days: a.days.join(","),
          startHour: a.startHour,
          endHour: a.endHour,
        })),
      },
    },
  });

  return jsonOk({ ok: true, id: staff.id, qrCode: staff.qrCode }, 201);
}
