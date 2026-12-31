import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { dateStr, slotsForEspace, addDaysStr } from "@/lib/amenities";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/espaces?date=YYYY-MM-DD — espaces + occupation temps réel d'une journée. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "espaces");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonOk({ espaces: [], date: dateStr(), days: [] });

  const residence = memberships[0]?.logement.residence;
  if (!residence) return jsonOk({ espaces: [], date: dateStr(), days: [] });
  const url = new URL(request.url);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") ?? "")
    ? (url.searchParams.get("date") as string)
    : dateStr();

  const espaces = await db.espace.findMany({
    where: { residenceId: residence.id, active: true },
    orderBy: { createdAt: "asc" },
  });

  const reservations = await db.reservation.findMany({
    where: { espace: { residenceId: residence.id }, date, statut: { in: ["CONFIRMED", "USED"] } },
    select: { espaceId: true, startMin: true, logementId: true, statut: true },
  });

  const myLogementIds = memberships.map((m) => m.logementId);
  const myWaitlists = await db.reservation.findMany({
    where: { logementId: { in: myLogementIds }, date, statut: "WAITLIST" },
    select: { espaceId: true, startMin: true },
  });
  const myBookings = await db.reservation.findMany({
    where: { logementId: { in: myLogementIds }, date, statut: { in: ["CONFIRMED", "USED", "WAITLIST"] } },
    select: { espaceId: true, startMin: true, statut: true },
  });

  const today = dateStr();
  const nowMin = date === today ? new Date().getUTCHours() * 60 + new Date().getUTCMinutes() : -1;

  const payload = espaces.map((e) => {
    const slots = slotsForEspace(e).map((slot) => {
      const taken = reservations.filter((r) => r.espaceId === e.id && r.startMin === slot.startMin).length;
      const mineBooking = myBookings.find(
        (b) => b.espaceId === e.id && b.startMin === slot.startMin
      );
      const mineWaitlist = myWaitlists.some(
        (w) => w.espaceId === e.id && w.startMin === slot.startMin
      );
      return {
        startMin: slot.startMin,
        endMin: slot.endMin,
        taken,
        capacity: e.capacity,
        full: taken >= e.capacity,
        mine: mineBooking?.statut ?? (mineWaitlist ? "WAITLIST" : null),
        past: nowMin >= 0 && slot.endMin <= nowMin,
      };
    });
    return {
      id: e.id,
      name: e.name,
      icon: e.icon,
      capacity: e.capacity,
      openHour: e.openHour,
      closeHour: e.closeHour,
      slotMinutes: e.slotMinutes,
      slots,
    };
  });

  // 7 jours navigables
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i));

  // Blocage pénalité actif ?
  const blockedUntil = memberships
    .map((m) => m.logement.bookingBlockedUntil)
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => b.getTime() - a.getTime())[0];

  return jsonOk({
    espaces: payload,
    date,
    days,
    myLogementIds,
    bookingBlockedUntil: blockedUntil && blockedUntil > new Date() ? blockedUntil.toISOString() : null,
  });
}
