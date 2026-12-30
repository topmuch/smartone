// ─────────────────────────────────────────────────────────────
// CORE — Smart Business : pointage boutiques, anti-triche, alertes
// Fuseau : Dakar = UTC+0, l'heure serveur (UTC) EST l'heure locale.
// Toute la logique partagée par les routes de pointage (BYOD et
// pointeuse QR rotatif) et le planificateur d'alertes est ici.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { appendScan } from "@/core/scan-journal";
import { haversineMeters, isWithinRadius, parseBoutiqueDetails } from "@/core/geofence";
import { notifyOrgMembers, parseOrgConfig } from "@/core/org";

/** Type de notification dédié au module business (alertes ouverture / absence). */
export const NOTIF_BUSINESS = "BUSINESS";

export const SALARY_TYPES = ["MENSUEL", "JOURNALIER", "HORAIRE"] as const;

// ─── Horaires / dates (Africa/Dakar = UTC) ───────────────────

/** Date locale du jour au format "YYYY-MM-DD" (Africa/Dakar). */
export function jourIso(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Jour ISO de la semaine : 1 = lundi … 7 = dimanche. */
export function jourSemaineIso(d: Date = new Date()): number {
  return d.getUTCDay() === 0 ? 7 : d.getUTCDay();
}

/** Minutes écoulées depuis minuit (heure locale Dakar). */
export function minutesDuJour(d: Date = new Date()): number {
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/** Libellé "HHhMM" d'un instant (heure locale Dakar). */
export function labelHeure(d: Date): string {
  return `${String(d.getUTCHours()).padStart(2, "0")}h${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** Début du jour local (minuit UTC du "YYYY-MM-DD" Dakar). */
export function debutDuJour(jour: string): Date {
  return new Date(`${jour}T00:00:00.000Z`);
}

/** Premier prénom d'un nom complet (messages de notification). */
export function premierPrenom(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}

/** Parse deviceMeta en objet sûr (retard, distance hors zone…). */
export function parseDeviceMeta(
  raw: string | null | undefined
): { retardMinutes?: number; distanceM?: number; rayonM?: number } {
  try {
    const parsed = JSON.parse(raw || "{}");
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
}

/** Valide un horaireParJour { "1".."7": { openHour, closeHour } } et le normalise. */
export function normalizeHoraireParJour(
  input: unknown
): Record<string, { openHour: number; closeHour: number }> {
  const out: Record<string, { openHour: number; closeHour: number }> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[1-7]$/.test(key)) continue;
    const v = value as { openHour?: unknown; closeHour?: unknown };
    const openHour = Math.round(Number(v.openHour));
    const closeHour = Math.round(Number(v.closeHour));
    if (!Number.isFinite(openHour) || !Number.isFinite(closeHour)) continue;
    if (openHour < 0 || openHour > 23 || closeHour < 1 || closeHour > 24 || closeHour <= openHour) continue;
    out[key] = { openHour, closeHour };
  }
  return out;
}

// ─── Présence du jour (source unique pour tous les écrans) ───

export type PresenceEmploye = {
  employeId: string;
  name: string;
  uniteId: string | null;
  entreeAt: Date | null;
  sortieAt: Date | null;
  /** Dernier scan ACCEPTED du jour = ENTRY. */
  present: boolean;
  /** Retard du premier ENTRY du jour (deviceMeta.retardMinutes). */
  retardMinutes: number;
};

/**
 * Présence de tous les employés d'une organisation (ou d'une seule boutique)
 * pour le jour courant, déduite du journal unifié : dernier scan ACCEPTED
 * ENTRY sans EXIT après = présent.
 */
export async function presencesDuJour(
  organisationId: string,
  options: { uniteId?: string; sujetId?: string } = {}
): Promise<PresenceEmploye[]> {
  const debut = debutDuJour(jourIso());
  const scans = await db.scans.findMany({
    where: {
      organisationId,
      sujetType: "EMPLOYE",
      result: "ACCEPTED",
      direction: { in: ["ENTRY", "EXIT"] },
      serverTime: { gte: debut },
      ...(options.uniteId ? { uniteId: options.uniteId } : {}),
      ...(options.sujetId ? { sujetId: options.sujetId } : {}),
    },
    orderBy: { serverTime: "asc" },
    select: {
      sujetId: true,
      personName: true,
      uniteId: true,
      direction: true,
      serverTime: true,
      deviceMeta: true,
    },
  });

  const map = new Map<string, PresenceEmploye>();
  for (const scan of scans) {
    const prev = map.get(scan.sujetId);
    const retard = parseDeviceMeta(scan.deviceMeta).retardMinutes ?? 0;
    map.set(scan.sujetId, {
      employeId: scan.sujetId,
      name: scan.personName,
      uniteId: scan.uniteId,
      entreeAt:
        scan.direction === "ENTRY" ? scan.serverTime : (prev?.entreeAt ?? null),
      sortieAt: scan.direction === "EXIT" ? scan.serverTime : null,
      present: scan.direction === "ENTRY",
      retardMinutes: scan.direction === "ENTRY" && !prev ? retard : (prev?.retardMinutes ?? 0),
    });
  }
  return [...map.values()];
}

/** Heure d'ouverture attendue d'un employé sur une boutique aujourd'hui (minutes, null si non défini). */
export async function heureOuvertureMinutesDuJour(
  employeId: string,
  uniteId: string,
  horaireParJour: Record<string, { openHour: number; closeHour: number }>,
  now: Date
): Promise<number | null> {
  const js = String(jourSemaineIso(now));
  const affectation = await db.affectationEmploye.findUnique({
    where: { employeId_uniteId: { employeId, uniteId } },
    select: { days: true, startHour: true },
  });
  if (affectation) {
    const jours = affectation.days.split(",").map((s) => s.trim());
    if (jours.includes(js)) return affectation.startHour * 60;
  }
  const horaire = horaireParJour[js];
  if (horaire && typeof horaire.openHour === "number") return horaire.openHour * 60;
  return null;
}

// ─── Pointage partagé (BYOD QR_UNITE + pointeuse QR_ROTATIF) ─

export type PointageRefus = {
  status: "REFUSED";
  reasonCode: string;
  reason: string;
};

export type PointageSucces = {
  status: "ACCEPTED";
  direction: "ENTRY" | "EXIT";
  heure: string;
  heureIso: string;
  boutique: { name: string };
  retardMinutes: number | null;
  alerts: string[];
};

export type PointageResult = PointageSucces | PointageRefus;

export type PointageInput = {
  unite: { id: string; organisationId: string; name: string; details: string | null };
  employe: { id: string; nom: string };
  /** dataURL compressée — obligatoire (anti-triche), photo live du moment. */
  selfie: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  method: "QR_UNITE" | "QR_ROTATIF";
  scannerUserId: string | null;
  scannerName: string | null;
};

async function journalRefus(
  input: PointageInput,
  direction: "ENTRY" | "EXIT",
  reason: string,
  geoOk: boolean | null,
  deviceMeta: Record<string, unknown> = {}
) {
  await appendScan({
    organisationId: input.unite.organisationId,
    uniteId: input.unite.id,
    direction,
    sujetType: "EMPLOYE",
    sujetId: input.employe.id,
    personName: input.employe.nom,
    scannerUserId: input.scannerUserId,
    scannerName: input.scannerName,
    method: input.method,
    selfieUrl: null,
    gpsLat: input.gpsLat,
    gpsLng: input.gpsLng,
    geoOk,
    result: "REFUSED",
    reason,
    deviceMeta: JSON.stringify(deviceMeta),
  });
}

/**
 * Cœur anti-triche du pointage (les 2 modes) :
 * 1. direction auto = dernier scan ACCEPTED du jour inverse ;
 * 2. selfie OBLIGATOIRE (photo live, jamais de galerie) ;
 * 3. GPS vérifié dans le rayon de la boutique si elle est géolocalisée ;
 * 4. retard calculé vs horaire d'ouverture (affectation ou boutique) ;
 * 5. statut boutique (1re entrée = OUVERTE, dernier sortant = FERMEE) + notifications patron/manager ;
 * 6. chaque refus est journalisé avec sa raison exacte (preuve anti-triche).
 */
export async function processPointage(input: PointageInput): Promise<PointageResult> {
  const now = new Date();
  const details = parseBoutiqueDetails(input.unite.details);
  const jour = jourIso(now);

  // 1. Direction auto : dernier scan ACCEPTED du jour dans CETTE boutique.
  const dernier = await db.scans.findFirst({
    where: {
      organisationId: input.unite.organisationId,
      uniteId: input.unite.id,
      sujetType: "EMPLOYE",
      sujetId: input.employe.id,
      result: "ACCEPTED",
      direction: { in: ["ENTRY", "EXIT"] },
      serverTime: { gte: debutDuJour(jour) },
    },
    orderBy: { serverTime: "desc" },
    select: { direction: true },
  });
  const direction: "ENTRY" | "EXIT" = dernier?.direction === "ENTRY" ? "EXIT" : "ENTRY";

  // 2. Selfie obligatoire.
  if (!input.selfie || !input.selfie.startsWith("data:image/")) {
    await journalRefus(input, direction, "SELFIE_REQUIS", null);
    return {
      status: "REFUSED",
      reasonCode: "SELFIE_REQUIS",
      reason: "Selfie obligatoire : prenez une photo de vous au moment du pointage.",
    };
  }

  // 3. GPS : vérifié dans le rayon si la boutique est géolocalisée.
  let geoOk: boolean | null = null;
  if (details.lat != null && details.lng != null) {
    if (input.gpsLat == null || input.gpsLng == null) {
      await journalRefus(input, direction, "GPS_REQUIS", null);
      return {
        status: "REFUSED",
        reasonCode: "GPS_REQUIS",
        reason: `Position GPS requise pour pointer à ${input.unite.name}. Activez la géolocalisation puis réessayez.`,
      };
    }
    const distanceM = Math.round(
      haversineMeters(input.gpsLat, input.gpsLng, details.lat, details.lng)
    );
    geoOk = isWithinRadius(input.gpsLat, input.gpsLng, details.lat, details.lng, details.rayonM);
    if (!geoOk) {
      await journalRefus(input, direction, "HORS_ZONE", false, {
        distanceM,
        rayonM: details.rayonM,
      });
      return {
        status: "REFUSED",
        reasonCode: "HORS_ZONE",
        reason: `Vous n'êtes pas dans la boutique (distance ${distanceM} m > rayon ${details.rayonM} m).`,
      };
    }
  }

  // 4. Retard (ENTRY seulement) : vs affectation du jour, sinon horaire boutique.
  let retardMinutes: number | null = null;
  if (direction === "ENTRY") {
    const ouvertureMin = await heureOuvertureMinutesDuJour(
      input.employe.id,
      input.unite.id,
      details.horaireParJour,
      now
    );
    if (ouvertureMin != null) {
      const ecart = minutesDuJour(now) - ouvertureMin;
      if (ecart > 0) retardMinutes = ecart;
    }
  }

  // 5. Journal unifié — scan accepté, horodatage serveur.
  await appendScan({
    organisationId: input.unite.organisationId,
    uniteId: input.unite.id,
    direction,
    sujetType: "EMPLOYE",
    sujetId: input.employe.id,
    personName: input.employe.nom,
    scannerUserId: input.scannerUserId,
    scannerName: input.scannerName,
    method: input.method,
    selfieUrl: input.selfie,
    gpsLat: input.gpsLat,
    gpsLng: input.gpsLng,
    geoOk,
    result: "ACCEPTED",
    reason: null,
    deviceMeta: JSON.stringify(
      direction === "ENTRY" ? { retardMinutes: retardMinutes ?? 0 } : {}
    ),
  });

  // 6. Statut boutique + notifications patron / manager.
  const alerts: string[] = [];
  const heureLabel = labelHeure(now);
  const prenom = premierPrenom(input.employe.nom);
  const statutExistant = await db.statutBoutiqueJour.findUnique({
    where: { uniteId_date: { uniteId: input.unite.id, date: jour } },
  });

  if (direction === "ENTRY" && !statutExistant) {
    await db.statutBoutiqueJour.create({
      data: {
        uniteId: input.unite.id,
        date: jour,
        statut: "OUVERTE",
        openedAt: now,
        openedByUserId: input.scannerUserId,
      },
    });
    await notifyOrgMembers(input.unite.organisationId, {
      title: `Boutique ${input.unite.name} ouverte à ${heureLabel}`,
      body: `Premier pointage de ${prenom} à ${heureLabel}.`,
      type: NOTIF_BUSINESS,
      roles: ["PATRON", "MANAGER"],
      push: true,
    });
    alerts.push(`Boutique ${input.unite.name} ouverte à ${heureLabel}`);
  } else if (direction === "ENTRY" && statutExistant && statutExistant.statut !== "OUVERTE") {
    // Réouverture après fermeture dans la même journée (V1 : on met à jour l'ouverture).
    await db.statutBoutiqueJour.update({
      where: { id: statutExistant.id },
      data: { statut: "OUVERTE", openedAt: now, openedByUserId: input.scannerUserId },
    });
  }

  if (direction === "EXIT") {
    const presences = await presencesDuJour(input.unite.organisationId, { uniteId: input.unite.id });
    const encorePresent = presences.some((p) => p.present && p.employeId !== input.employe.id);
    if (!encorePresent && statutExistant && statutExistant.statut === "OUVERTE") {
      await db.statutBoutiqueJour.update({
        where: { id: statutExistant.id },
        data: { statut: "FERMEE", closedAt: now, closedByUserId: input.scannerUserId },
      });
      await notifyOrgMembers(input.unite.organisationId, {
        title: `Boutique ${input.unite.name} fermée à ${heureLabel}`,
        body: `Dernier pointage : ${prenom} à ${heureLabel}.`,
        type: NOTIF_BUSINESS,
        roles: ["PATRON", "MANAGER"],
        push: true,
      });
      alerts.push(`Boutique ${input.unite.name} fermée à ${heureLabel}`);
    }
  }

  return {
    status: "ACCEPTED",
    direction,
    heure: heureLabel,
    heureIso: now.toISOString(),
    boutique: { name: input.unite.name },
    retardMinutes,
    alerts,
  };
}

// ─── Planificateur : alertes ouverture / absence ─────────────

/**
 * Pour chaque organisation BUSINESS active (throttlée par org via SweepState,
 * exécution minute par minute) :
 * - openHour + N min (config alertes.absenceMinute, défaut 15) : boutique
 *   toujours FERMEE → alerte PATRON/MANAGER (push) + flag alerteOuverture ;
 * - employés affectés aujourd'hui sans ENTRY → alerte individuelle (une seule
 *   fois par boutique et par jour : flag alerteAbsence).
 */
export async function sweepBusinessAlerts(now: Date): Promise<void> {
  const orgs = await db.organisation.findMany({
    where: { type: "BUSINESS", status: "ACTIVE" },
    select: { id: true, name: true, config: true },
  });
  const jour = jourIso(now);
  const jourSemaine = String(jourSemaineIso(now));
  const nowMin = minutesDuJour(now);
  const debut = debutDuJour(jour);

  for (const org of orgs) {
    const key = `business-ouverture-${org.id}`;
    const state = await db.sweepState.findUnique({ where: { key } });
    if (state && now.getTime() - state.lastRun.getTime() < 60_000) continue;
    await db.sweepState.upsert({
      where: { key },
      create: { key, lastRun: now },
      update: { lastRun: now },
    });

    const config = parseOrgConfig(org.config);
    const absenceMinute = config.alertes?.absenceMinute ?? 15;

    const boutiques = await db.unite.findMany({
      where: { organisationId: org.id, type: "BOUTIQUE", active: true },
      select: { id: true, name: true, details: true },
    });

    for (const boutique of boutiques) {
      const details = parseBoutiqueDetails(boutique.details);
      const horaire = details.horaireParJour[jourSemaine];
      if (!horaire || typeof horaire.openHour !== "number") continue;
      if (nowMin < horaire.openHour * 60 + absenceMinute) continue;

      let statut = await db.statutBoutiqueJour.findUnique({
        where: { uniteId_date: { uniteId: boutique.id, date: jour } },
      });

      // 1. Boutique toujours fermée après l'heure d'ouverture + marge.
      if ((!statut || statut.statut === "FERMEE") && !statut?.alerteOuverture) {
        const heureLabel = labelHeure(now);
        await notifyOrgMembers(org.id, {
          title: `Boutique ${boutique.name} toujours fermée à ${heureLabel}`,
          body: `Ouverture attendue à ${horaire.openHour}h — aucun pointage d'entrée enregistré.`,
          type: NOTIF_BUSINESS,
          roles: ["PATRON", "MANAGER"],
          push: true,
        });
        statut = await db.statutBoutiqueJour.upsert({
          where: { uniteId_date: { uniteId: boutique.id, date: jour } },
          create: { uniteId: boutique.id, date: jour, statut: "FERMEE", alerteOuverture: true },
          update: { alerteOuverture: true },
        });
      }

      // 2. Employés affectés aujourd'hui qui n'ont pas pointé (une seule fois).
      if (statut?.alerteAbsence) continue;
      const affectations = await db.affectationEmploye.findMany({
        where: {
          uniteId: boutique.id,
          days: { contains: jourSemaine },
          employe: { active: true, organisationId: org.id },
        },
        include: { employe: { include: { user: { select: { name: true } } } } },
      });
      if (affectations.length > 0) {
        const absents: string[] = [];
        for (const aff of affectations) {
          const entry = await db.scans.findFirst({
            where: {
              organisationId: org.id,
              uniteId: boutique.id,
              sujetType: "EMPLOYE",
              sujetId: aff.employeId,
              direction: "ENTRY",
              result: "ACCEPTED",
              serverTime: { gte: debut },
            },
            select: { id: true },
          });
          if (!entry) absents.push(premierPrenom(aff.employe.user.name));
        }
        if (absents.length > 0) {
          await notifyOrgMembers(org.id, {
            title: `Boutique ${boutique.name} : absence au pointage`,
            body: absents.map((prenom) => `${prenom} n'a pas pointé à la boutique ${boutique.name}`).join(" · "),
            type: NOTIF_BUSINESS,
            roles: ["PATRON", "MANAGER"],
            push: true,
          });
        }
      }
      await db.statutBoutiqueJour.upsert({
        where: { uniteId_date: { uniteId: boutique.id, date: jour } },
        create: { uniteId: boutique.id, date: jour, statut: "FERMEE", alerteAbsence: true },
        update: { alerteAbsence: true },
      });
    }
  }
}
