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
import { isWhatsAppConfigured, sendWhatsApp } from "@/lib/whatsapp";
import { formatNomPropre } from "@/lib/utils";

/** Type de notification dédié au module business (alertes ouverture / absence). */
export const NOTIF_BUSINESS = "BUSINESS";

export const SALARY_TYPES = ["MENSUEL", "JOURNALIER", "HORAIRE"] as const;

// ─── Jours d'indisponibilité déclarés par le patron ─────────
/** Types de journée autorisée : pas d'alerte, pas de retenue paie. */
export const TYPES_INDISPONIBILITE = ["PERMISSION", "CONGE", "MALADIE", "FERIE"] as const;
export type TypeIndisponibilite = (typeof TYPES_INDISPONIBILITE)[number];

export const LABELS_INDISPONIBILITE: Record<string, string> = {
  PERMISSION: "Permission",
  CONGE: "Congé",
  MALADIE: "Maladie",
  FERIE: "Jour férié",
};

// ─── Règles de retard (dashboard, pointage, journal) ────────
/** Un retard n'est compté qu'au-delà de l'heure d'arrivée + 15 minutes. */
export const TOLERANCE_RETARD_MIN = 15;
/** Au-delà de 120 minutes : « Arrivée hors horaire » (rouge), non comptée comme un retard. */
export const SEUIL_HORS_HORAIRE_MIN = 120;
/** Alerte « boutique toujours fermée » : minutes après l'heure d'ouverture (défaut 30). */
export const MARGE_ALERTE_OUVERTURE_MIN = 30;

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

/** Parse deviceMeta en objet sûr (retard, hors horaire, distance hors zone…). */
export function parseDeviceMeta(
  raw: string | null | undefined
): { retardMinutes?: number; distanceM?: number; rayonM?: number; horsHoraire?: boolean; ecartMinutes?: number } {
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

/** Valide une liste de jours de fermeture hebdomadaire (1 = lundi … 7 = dimanche). */
export function normalizeJoursFermes(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const nums = input
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7);
  return [...new Set(nums)].sort((a, b) => a - b);
}

/** Libellés des jours de la semaine (1 = lundi … 7 = dimanche). */
export const JOURS_SEMAINE_LABELS: Record<string, string> = {
  "1": "lundi",
  "2": "mardi",
  "3": "mercredi",
  "4": "jeudi",
  "5": "vendredi",
  "6": "samedi",
  "7": "dimanche",
};

/** Libellé « 08h » d'une heure entière (0 → « 00h », 24 → « 24h »). */
export function labelHeureEntiere(h: number): string {
  return `${String(Math.max(0, Math.min(24, Math.round(h)))).padStart(2, "0")}h`;
}

/** Marge de sortie après la fermeture : un employé encore sur place à la fermeture
 *  peut quand même pointer sa SORTIE pendant 30 min (sinon sa sortie ne serait
 *  jamais enregistrée et la paie du jour serait fausse). */
export const GRACE_SORTIE_APRES_FERMETURE_MIN = 30;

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
  /** Entrée à plus de 120 min de l'horaire : « Arrivée hors horaire » (rouge), pas un retard. */
  horsHoraire: boolean;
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

  // 1 bis. Horaires d'ouverture de la boutique (définis par le patron dans
  // Paramètres) : en dehors de l'ouverture, LE SCAN NE MARCHE PAS — la
  // boutique est fermée. Le refus est journalisé comme preuve anti-triche.
  // Règles :
  //   • jour dans joursFermes → refus toute la journée (« fermée le dimanche ») ;
  //   • avant l'heure d'ouverture → refus (« ouvre à 08h ») ;
  //   • à partir de l'heure de fermeture → ENTRY refusé ; la SORTIE reste
  //     possible 30 min (GRACE_SORTIE_APRES_FERMETURE_MIN) pour que l'équipe
  //     sur place puisse pointer sa sortie — au-delà, refus aussi ;
  //   • aucun horaire défini pour la boutique → scan possible 24h/24
  //     (comportement historique conservé).
  const horaireJour = details.horaireParJour[String(jourSemaineIso(now))];
  const jourFerme = details.joursFermes.includes(jourSemaineIso(now));
  if (jourFerme || horaireJour) {
    const nowMin = minutesDuJour(now);
    const fermetureMin = (horaireJour?.closeHour ?? 24) * 60;
    const ouvertureMin = (horaireJour?.openHour ?? 0) * 60;
    const fermeAujourdhui = jourFerme;
    const avantOuverture = !fermeAujourdhui && nowMin < ouvertureMin;
    const apresFermeture = !fermeAujourdhui && nowMin >= fermetureMin;
    const graceSortie = apresFermeture && direction === "EXIT" && nowMin < fermetureMin + GRACE_SORTIE_APRES_FERMETURE_MIN;
    if (fermeAujourdhui || avantOuverture || (apresFermeture && !graceSortie)) {
      await journalRefus(input, direction, "BOUTIQUE_FERMEE", null, {
        fermeTouteLaJournee: fermeAujourdhui || undefined,
        openHour: horaireJour?.openHour,
        closeHour: horaireJour?.closeHour,
        minutesDuJour: nowMin,
        ...(graceSortie ? {} : { direction }),
      });
      const nomBoutique = input.unite.name;
      const jourLabel = JOURS_SEMAINE_LABELS[String(jourSemaineIso(now))] ?? "";
      return {
        status: "REFUSED",
        reasonCode: "BOUTIQUE_FERMEE",
        reason: fermeAujourdhui
          ? `Boutique fermée — ${nomBoutique} est fermée le ${jourLabel}.`
          : avantOuverture
            ? `Boutique fermée — ${nomBoutique} ouvre à ${labelHeureEntiere(horaireJour!.openHour)}. Réessayez après l'ouverture.`
            : `Boutique fermée — ${nomBoutique} a fermé à ${labelHeureEntiere(horaireJour!.closeHour)}.`,
      };
    }
  }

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
  //    TOLÉRANCE 15 min : un pointage en avance ou ≤ 15 min n'est JAMAIS un retard.
  //    Au-delà de 120 min : « Arrivée hors horaire » — flag dédié, non compté comme retard.
  let retardMinutes: number | null = null;
  let horsHoraire = false;
  if (direction === "ENTRY") {
    const ouvertureMin = await heureOuvertureMinutesDuJour(
      input.employe.id,
      input.unite.id,
      details.horaireParJour,
      now
    );
    if (ouvertureMin != null) {
      const ecart = minutesDuJour(now) - ouvertureMin;
      if (ecart > SEUIL_HORS_HORAIRE_MIN) {
        horsHoraire = true;
      } else if (ecart > TOLERANCE_RETARD_MIN) {
        retardMinutes = ecart;
      }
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
      direction === "ENTRY"
        ? { retardMinutes: retardMinutes ?? 0, ...(horsHoraire ? { horsHoraire: true } : {}) }
        : {}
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
      title: `${input.unite.name} ouverte à ${heureLabel}`,
      body: `Premier pointage de ${prenom} à ${heureLabel}.`,
      type: NOTIF_BUSINESS,
      roles: ["PATRON", "MANAGER"],
      push: true,
    });
    alerts.push(`${input.unite.name} ouverte à ${heureLabel}`);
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
        title: `${input.unite.name} fermée à ${heureLabel}`,
        body: `Dernier pointage : ${prenom} à ${heureLabel}.`,
        type: NOTIF_BUSINESS,
        roles: ["PATRON", "MANAGER"],
        push: true,
      });
      alerts.push(`${input.unite.name} fermée à ${heureLabel}`);
    }
  }

  return {
    status: "ACCEPTED",
    direction,
    heure: heureLabel,
    heureIso: now.toISOString(),
    boutique: { name: input.unite.name },
    retardMinutes,
    horsHoraire,
    alerts,
  };
}

// ─── Planificateur : alertes ouverture / absence ─────────────

/**
 * Numéros WhatsApp des patrons (et managers) de l'organisation — alertes temps réel.
 * Le numéro est celui du compte SmartOne du patron (User.phone).
 */
async function patronsWhatsAppDeOrg(orgId: string): Promise<{ name: string; phone: string }[]> {
  const membres = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, status: "ACTIVE", role: { in: ["PATRON", "MANAGER"] } },
    include: { user: { select: { name: true, phone: true } } },
  });
  return membres
    .map((m) => m.user)
    .filter((u): u is { name: string; phone: string } => Boolean(u.phone));
}

/** Envoie une alerte WhatsApp réelle à chaque patron (Twilio). Journalise sans bloquer le sweep. */
async function alerterPatronsWhatsApp(orgId: string, message: string): Promise<void> {
  if (!isWhatsAppConfigured()) return;
  const patrons = await patronsWhatsAppDeOrg(orgId);
  for (const p of patrons) {
    const res = await sendWhatsApp(p.phone, message);
    if (!res.ok) console.error("[sweep-business] WhatsApp patron non envoyé:", res.error);
  }
}

/**
 * Planificateur d'alertes Smart Business (exécuté minute par minute, throttlé
 * par organisation via SweepState) :
 *
 * 1. ALERTE ABSENCE AUTOMATIQUE — pour chaque employé affecté aujourd'hui qui
 *    n'a PAS pointé : déclenchée à son horaire d'arrivée + tolérance
 *    (config alertes.absenceMinute, défaut 15 → 9h00 + 15 = alerte à 9h16 env.)
 *    « ⚠️ FATOU NIANG n'a pas pointé à Amina Boutique. Absence ou retard ? »
 *    (notification in-app + push + WhatsApp réel au patron).
 *
 * 2. ALERTE BOUTIQUE NON OUVERTE — à l'heure d'ouverture + 30 min sans aucun
 *    pointage d'entrée :
 *    « 🚨 Amina Boutique n'est toujours pas ouverte » (+ WhatsApp patron).
 *
 * 3. JOURS AUTORISÉS — un employé en Permission / Congé / Maladie / Jour férié
 *    (déclaré par le patron) ne déclenche AUCUNE alerte ; si toute l'équipe du
 *    jour est autorisée, la boutique n'est pas non plus signalée « non ouverte ».
 *
 * Anti-doublon : flags alerteOuverture / alerteAbsence sur StatutBoutiqueJour
 * (une seule rafale d'alertes par boutique et par jour).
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
    const absenceMinute = config.alertes?.absenceMinute ?? TOLERANCE_RETARD_MIN;
    const ouvertureMinute = config.alertes?.ouvertureMinute ?? MARGE_ALERTE_OUVERTURE_MIN;

    const boutiques = await db.unite.findMany({
      where: { organisationId: org.id, type: "BOUTIQUE", active: true },
      select: { id: true, name: true, details: true },
    });

    // Jours autorisés du jour pour cette organisation : employéId → type.
    const indisponibilites = await db.indisponibiliteEmploye.findMany({
      where: { date: jour, employe: { organisationId: org.id, active: true } },
      select: { employeId: true, type: true },
    });
    const indisponibles = new Set(indisponibilites.map((i) => i.employeId));

    for (const boutique of boutiques) {
      const details = parseBoutiqueDetails(boutique.details);
      const horaire = details.horaireParJour[jourSemaine];

      // Boutique fermée toute la journée (jour de fermeture hebdomadaire défini
      // par le patron) : aucune alerte « non ouverte » ni « absence » ce jour —
      // l'équipe n'est pas censée pointer.
      if (details.joursFermes.includes(Number(jourSemaine))) continue;

      // Affectations du jour (employés actifs attendus dans CETTE boutique).
      const affectations = await db.affectationEmploye.findMany({
        where: {
          uniteId: boutique.id,
          days: { contains: jourSemaine },
          employe: { active: true, organisationId: org.id },
        },
        include: { employe: { include: { user: { select: { id: true, name: true } } } } },
      });
      const affectationsActives = affectations.filter((a) => !indisponibles.has(a.employeId));

      let statut = await db.statutBoutiqueJour.findUnique({
        where: { uniteId_date: { uniteId: boutique.id, date: jour } },
      });

      // ── 1. Alerte « boutique non ouverte » ─────────────────────
      // Horaire de la boutique, sinon le plus tôt des affectations du jour.
      const ouvertureAttendueMin = horaire
        ? horaire.openHour * 60
        : affectationsActives.length
          ? Math.min(...affectationsActives.map((a) => a.startHour)) * 60
          : null;
      const equipeToutAutorisee = affectations.length > 0 && affectationsActives.length === 0;
      const aDejaOuvert = Boolean(statut?.openedAt);
      if (
        ouvertureAttendueMin != null &&
        !equipeToutAutorisee &&
        !aDejaOuvert &&
        nowMin >= ouvertureAttendueMin + ouvertureMinute &&
        !statut?.alerteOuverture
      ) {
        const heureLabel = labelHeure(now);
        const ouvertureLabel = `${Math.floor(ouvertureAttendueMin / 60)}h`;
        await notifyOrgMembers(org.id, {
          title: `🚨 ${boutique.name} n'est toujours pas ouverte`,
          body: `Ouverture attendue à ${ouvertureLabel} — aucun pointage d'entrée à ${heureLabel}. Appelez votre employé maintenant.`,
          type: NOTIF_BUSINESS,
          roles: ["PATRON", "MANAGER"],
          push: true,
        });
        await alerterPatronsWhatsApp(
          org.id,
          `🚨 ${boutique.name} n'est toujours pas ouverte.\nOuverture attendue à ${ouvertureLabel} — aucun pointage d'entrée à ${heureLabel}.\nSmartOne — Smart Business`
        );
        statut = await db.statutBoutiqueJour.upsert({
          where: { uniteId_date: { uniteId: boutique.id, date: jour } },
          create: { uniteId: boutique.id, date: jour, statut: "FERMEE", alerteOuverture: true },
          update: { alerteOuverture: true },
        });
      }

      // ── 2. Alerte absence individuelle par employé ─────────────
      // Déclenchée à SON horaire d'arrivée + tolérance (défaut 15 min).
      if (statut?.alerteAbsence) continue;

      const absents: { nom: string; startHour: number }[] = [];
      let tousVerifies = affectationsActives.length > 0;
      for (const aff of affectationsActives) {
        const startMin = aff.startHour * 60;
        if (nowMin < startMin + absenceMinute) {
          tousVerifies = false; // employé pas encore concerné (ex. horaire 10h)
          continue;
        }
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
        if (!entry) absents.push({ nom: formatNomPropre(aff.employe.user.name), startHour: aff.startHour });
      }

      // Une notification + un WhatsApp par employé absent (actionnable un par un).
      for (const absent of absents) {
        const heureLabel = labelHeure(now);
        const horaireLabel = `${absent.startHour}h`;
        await notifyOrgMembers(org.id, {
          title: `⚠️ ${absent.nom} n'a pas pointé à ${boutique.name}`,
          body: `Absence ou retard ? Horaire prévu : ${horaireLabel} — aucun pointage d'entrée à ${heureLabel}.`,
          type: NOTIF_BUSINESS,
          roles: ["PATRON", "MANAGER"],
          push: true,
        });
        await alerterPatronsWhatsApp(
          org.id,
          `⚠️ ${absent.nom} n'a pas pointé à ${boutique.name}. Absence ou retard ?\nHoraire prévu : ${horaireLabel} — vérifié à ${heureLabel}.\nSmartOne — Smart Business`
        );
      }

      // Flag anti-doublon : posé seulement quand TOUS les employés du jour ont
      // dépassé leur seuil (employés à horaires différents alertés chacun à l'heure).
      if (tousVerifies) {
        await db.statutBoutiqueJour.upsert({
          where: { uniteId_date: { uniteId: boutique.id, date: jour } },
          create: { uniteId: boutique.id, date: jour, statut: "FERMEE", alerteAbsence: true },
          update: { alerteAbsence: true },
        });
      }
    }
  }
}
