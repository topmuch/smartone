// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Onglet Bus : affectation de l'enfant, bus, arrêt, passages
// du jour (montée / descente) et position GPS récente si disponible.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireModule, organisationOrgKey } from "@/core/modules";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const eleveId = new URL(request.url).searchParams.get("eleveId");
  if (!eleveId) return jsonError("eleveId requis", 400);
  const lien = await db.tuteur.findFirst({
    where: { eleveId, userId: user.id },
    include: { eleve: { select: { id: true, firstName: true, organisationId: true } } },
  });
  if (!lien) return jsonError("Accès réservé au tuteur de cet élève", 403);
  const moduleError = await requireModule(organisationOrgKey(lien.eleve.organisationId), "bus");
  if (moduleError) return moduleError;

  const affectation = await db.affectationBus.findFirst({
    where: { eleveId },
    include: { bus: { select: { id: true, name: true, chauffeur: true, phone: true } } },
  });

  const depuis = new Date(Date.now() - 86_400_000);
  const scans = await db.scans.findMany({
    where: { sujetType: "ELEVE", sujetId: eleveId, direction: "BUS", result: "ACCEPTED", serverTime: { gte: depuis } },
    select: { serverTime: true, gpsLat: true, gpsLng: true },
    orderBy: { serverTime: "desc" },
    take: 10,
  });

  const fmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const dernierAvecGps = scans.find((s) => s.gpsLat !== null && s.gpsLng !== null);

  return jsonOk({
    bus: affectation ? { name: affectation.bus.name, chauffeur: affectation.bus.chauffeur, phone: affectation.bus.phone, arret: affectation.arret } : null,
    passages: scans.map((s) => ({ at: s.serverTime.toISOString(), label: fmt.format(s.serverTime), gps: s.gpsLat !== null && s.gpsLng !== null })),
    busPosition: dernierAvecGps && dernierAvecGps.gpsLat !== null && dernierAvecGps.gpsLng !== null
      ? { lat: dernierAvecGps.gpsLat, lng: dernierAvecGps.gpsLng, heure: fmt.format(dernierAvecGps.serverTime) }
      : null,
  });
}
