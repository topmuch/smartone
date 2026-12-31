// ─────────────────────────────────────────────────────────────
// Smart Business — Dashboard temps réel du patron / manager
// GET ?orgId — grille des boutiques, employés du jour, compteurs,
// intégrité du journal, 5 dernières alertes BUSINESS + scans du jour
// enrichis (selfie, GPS + distance) pour les alertes de pointage.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { verifyScanChain } from "@/core/scan-journal";
import { haversineMeters, parseBoutiqueDetails } from "@/core/geofence";
import {
  jourIso,
  jourSemaineIso,
  LABELS_INDISPONIBILITE,
  NOTIF_BUSINESS,
  parseDeviceMeta,
  presencesDuJour,
} from "@/core/business";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const jour = jourIso();
  const jourSemaine = String(jourSemaineIso());

  const boutiques = await db.unite.findMany({
    where: { organisationId: orgId, type: "BOUTIQUE", active: true },
    orderBy: { createdAt: "asc" },
  });
  const [employes, presences, statuts, scansDuJour, indisponibilitesJour] = await Promise.all([
    db.employe.findMany({
      where: { organisationId: orgId, active: true },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { name: true } }, affectations: true },
    }),
    presencesDuJour(orgId),
    db.statutBoutiqueJour.findMany({
      where: { uniteId: { in: boutiques.map((b) => b.id) }, date: jour },
    }),
    db.scans.findMany({
      where: {
        organisationId: orgId,
        sujetType: "EMPLOYE",
        serverTime: { gte: new Date(`${jour}T00:00:00.000Z`) },
      },
      orderBy: { serverTime: "desc" },
      take: 12,
      include: { unite: { select: { name: true } } },
    }),
    // Jours autorisés du jour (Permission / Congé / Maladie / Férié) : jamais « Absent ».
    db.indisponibiliteEmploye.findMany({
      where: { date: jour, employe: { organisationId: orgId, active: true } },
      select: { id: true, employeId: true, type: true, note: true },
    }),
  ]);
  const indisponiblesById = new Map(indisponibilitesJour.map((i) => [i.employeId, i]));

  // Affectations du jour par boutique : sert d'horaire de secours quand la
  // boutique n'a pas d'horaireParJour (l'horaire défini dans Employés &
  // boutiques doit TOUJOURS remonter au tableau de bord — jamais « Horaire
  // non défini » alors qu'un horaire existe).
  const affectations = await db.affectationEmploye.findMany({
    where: { employe: { organisationId: orgId } },
    select: { uniteId: true, days: true, startHour: true, endHour: true, employeId: true },
  });
  const affectationsDuJourParBoutique = new Map<string, { startHour: number; endHour: number }[]>();
  for (const aff of affectations) {
    if (!aff.days.split(",").map((s) => s.trim()).includes(jourSemaine)) continue;
    const list = affectationsDuJourParBoutique.get(aff.uniteId) ?? [];
    list.push({ startHour: aff.startHour, endHour: aff.endHour });
    affectationsDuJourParBoutique.set(aff.uniteId, list);
  }

  const openedByUserIds = [...new Set(statuts.map((s) => s.openedByUserId).filter((v): v is string => Boolean(v)))];
  const openers = openedByUserIds.length
    ? await db.user.findMany({ where: { id: { in: openedByUserIds } }, select: { id: true, name: true } })
    : [];
  const openersById = new Map(openers.map((u) => [u.id, u.name]));

  const grilleBoutiques = boutiques.map((b) => {
    const details = parseBoutiqueDetails(b.details);
    const statut = statuts.find((s) => s.uniteId === b.id) ?? null;
    const presents = presences.filter((p) => p.present && p.uniteId === b.id);
    const alerte =
      statut && statut.statut === "FERMEE" && statut.alerteOuverture
        ? "Toujours fermée après l'heure d'ouverture"
        : statut?.alerteAbsence
          ? "Absences de pointage signalées"
          : null;
    // Horaire du jour : boutique d'abord, sinon plage des affectations du jour.
    // Jour de fermeture hebdomadaire → pas d'horaire affiché (boutique fermée).
    const fermeeAujourdhui = details.joursFermes.includes(Number(jourSemaine));
    const affsJour = affectationsDuJourParBoutique.get(b.id) ?? [];
    const horaireDuJour = fermeeAujourdhui
      ? null
      : details.horaireParJour[jourSemaine] ??
        (affsJour.length
          ? {
              openHour: Math.min(...affsJour.map((a) => a.startHour)),
              closeHour: Math.max(...affsJour.map((a) => a.endHour)),
            }
          : null);
    return {
      id: b.id,
      name: b.name,
      statut: statut?.statut ?? "FERMEE",
      openedAt: statut?.openedAt?.toISOString() ?? null,
      openedByName: statut?.openedByUserId ? (openersById.get(statut.openedByUserId) ?? null) : null,
      closedAt: statut?.closedAt?.toISOString() ?? null,
      employesPresents: presents.map((p) => p.name),
      horaireDuJour,
      fermeeAujourdhui,
      lat: details.lat,
      lng: details.lng,
      rayonM: details.rayonM,
      alerte,
    };
  });

  const employesDuJour = employes.map((e) => {
    const presence = presences.find((p) => p.employeId === e.id) ?? null;
    const affectationJour = e.affectations.find((a) =>
      a.days.split(",").map((s) => s.trim()).includes(jourSemaine)
    );
    const attendu = Boolean(affectationJour);
    const indispo = indisponiblesById.get(e.id) ?? null;
    // Jour autorisé (permission/congé/maladie/férié) : jamais « ABSENT », jamais d'alerte.
    // Mais une présence réelle reste « PRESENT » — l'autorisation n'efface pas un pointage.
    const statutJour: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR" | "AUTORISE" =
      indispo && !presence?.present && !presence?.sortieAt
        ? "AUTORISE"
        : presence?.present
          ? "PRESENT"
          : presence?.sortieAt
            ? "SORTI"
            : attendu
              ? "ABSENT"
              : "A_VENIR";
    return {
      id: e.id,
      name: e.user.name,
      poste: e.poste,
      statut: statutJour,
      entreeAt: presence?.entreeAt?.toISOString() ?? null,
      sortieAt: presence?.sortieAt?.toISOString() ?? null,
      retardMinutes: presence?.retardMinutes ?? 0,
      // Journée autorisée déclarée par le patron (badge violet + libellé exact).
      indispoId: indispo?.id ?? null,
      indispoType: indispo?.type ?? null,
      indispoLabel: indispo ? LABELS_INDISPONIBILITE[indispo.type] ?? indispo.type : null,
      indispoNote: indispo?.note ?? null,
      // Horaire planifié du jour (Employés & boutiques) — affiché même sans pointage.
      horaire: affectationJour
        ? { startHour: affectationJour.startHour, endHour: affectationJour.endHour }
        : null,
    };
  });

  // Positions GPS des boutiques : distance de chaque scan calculée côté serveur.
  const coordsParBoutique = new Map(
    boutiques.map((b) => {
      const d = parseBoutiqueDetails(b.details);
      return [b.id, d.lat != null && d.lng != null ? { lat: d.lat, lng: d.lng } : null] as const;
    })
  );

  const scansAlertes = scansDuJour.map((s) => {
    const meta = parseDeviceMeta(s.deviceMeta);
    const coords = coordsParBoutique.get(s.uniteId ?? "");
    const distanceM =
      s.gpsLat != null && s.gpsLng != null && coords
        ? Math.round(haversineMeters(s.gpsLat, s.gpsLng, coords.lat, coords.lng))
        : null;
    return {
      id: s.id,
      serverTime: s.serverTime.toISOString(),
      direction: s.direction,
      result: s.result,
      reason: s.reason,
      method: s.method,
      personName: s.personName,
      employeId: s.sujetId,
      uniteName: s.unite?.name ?? null,
      uniteLat: coords?.lat ?? null,
      uniteLng: coords?.lng ?? null,
      geoOk: s.geoOk,
      gpsLat: s.gpsLat,
      gpsLng: s.gpsLng,
      distanceM,
      retardMinutes: s.direction === "ENTRY" ? meta.retardMinutes ?? 0 : null,
      horsHoraire: Boolean(meta.horsHoraire),
      hasSelfie: Boolean(s.selfieUrl),
      scannerName: s.scannerName,
    };
  });

  const [integrity, alertes] = await Promise.all([
    verifyScanChain(orgId),
    db.notification.findMany({
      where: { userId: user.id, type: NOTIF_BUSINESS },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, body: true, createdAt: true, read: true },
    }),
  ]);

  return jsonOk({
    jour,
    boutiques: grilleBoutiques,
    employesDuJour,
    scansAlertes,
    compteurs: {
      boutiquesTotal: grilleBoutiques.length,
      boutiquesOuvertes: grilleBoutiques.filter((b) => b.statut === "OUVERTE").length,
      employesPresents: presences.filter((p) => p.present).length,
      employesTotal: employesDuJour.length,
      retards: employesDuJour.filter((e) => e.retardMinutes > 0).length,
      // Un employé en permission/congé/maladie/férié n'est JAMAIS compté absent.
      absences: employesDuJour.filter((e) => e.statut === "ABSENT").length,
      absencesAutorisees: employesDuJour.filter((e) => e.statut === "AUTORISE").length,
    },
    integrity,
    alertes,
  });
}
