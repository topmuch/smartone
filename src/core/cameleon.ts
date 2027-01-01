// ─────────────────────────────────────────────────────────────
// CORE — Carte caméléon + calendrier des fermetures (Smart School).
//
// 1) CALENDRIER : jours de fermeture par école (fériés Sénégal préchargés,
//    fêtes religieuses ajustables, vacances, fermetures exceptionnelles).
//    Un jour fermé : aucune alerte non-arrivée, aucun absent comptabilisé,
//    pas de cantine facturée, pas de bus — bandeau des deux côtés.
//
// 2) CAMÉLÉON : la carte scannée /e/<code> change de visage selon l'heure et
//    la situation. Après l'heure limite (fermeture + délai de bascule), si
//    l'enfant n'a pas été scanné à la sortie (école ou bus), la carte bascule
//    en mode urgence : contact DIRECT (WhatsApp / téléphone) vers le parent
//    désigné s'il l'a autorisé, sinon vers l'école. Priorité absolue : un
//    enfant perdu doit être retrouvé — aucun compte à créer pour la personne
//    qui scanne, aucun relais masqué.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { appendScan } from "@/core/scan-journal";
import { notifyUsers } from "@/lib/notify";
import { dakarDateStr, dakarDayOfWeek, dakarHourMinute, formatHHhMM, parseHHMM } from "@/core/time-dakar";
import { parseOrgConfig, type OrgConfig } from "@/core/org";
import type { ScheduleState } from "@/core/school";

// ═════════════════════════════════════════════════════════════
// CALENDRIER — jours de fermeture
// ═════════════════════════════════════════════════════════════

/** Jours fériés fixes du Sénégal (préchargés pour chaque école). */
export const FERIES_FIXES_SENEGAL: { month: number; day: number; label: string }[] = [
  { month: 1, day: 1, label: "Jour de l'an" },
  { month: 4, day: 4, label: "Fête de l'indépendance" },
  { month: 5, day: 1, label: "Fête du travail" },
  { month: 8, day: 15, label: "Assomption" },
  { month: 11, day: 1, label: "Toussaint" },
  { month: 12, day: 25, label: "Noël" },
];

/** Fêtes religieuses à date variable — proposées à la direction (ajustables). */
export const FETES_RELIGIEUSES_PROPOSEES = [
  "Korité",
  "Tabaski",
  "Tamkharit",
  "Maouloud",
  "Magal de Touba",
  "Pâques",
  "Pentecôte",
] as const;

export const TYPE_FERMETURE_LABELS: Record<string, string> = {
  FERIE: "Jour férié",
  RELIGIEUX: "Fête religieuse",
  VACANCES: "Vacances scolaires",
  EXCEPTIONNEL: "Fermeture exceptionnelle",
};

/** Libellé de fermeture toujours propre, partout (parent, école, carte QR) :
 *  « Vacances de Noël » avec un s et un accent — jamais « Vacance de Noel ».
 *  Corrige à l'affichage les libellés saisis avant la normalisation (la base
 *  existante est préservée : aucune écriture). Tabaski, Korité, Pâques,
 *  Toussaint… passent tels quels. */
export function libelleFermeture(label: string | null | undefined): string {
  const l = (label ?? "").trim();
  if (!l) return l;
  if (/^vacance\s+de\s+no[eèéë]?l?$/i.test(l)) return "Vacances de Noël";
  if (/^vacances\s+de\s+no[eèéë]?l?$/i.test(l)) return "Vacances de Noël";
  return l;
}

/** Fermeture couvrant une date (YYYY-MM-DD) — null si jour d'école normal. */
export async function fermetureLe(organisationId: string, date: string): Promise<{ type: string; label: string; startDate: string; endDate: string } | null> {
  const f = await db.jourFermeture.findFirst({
    where: { organisationId, startDate: { lte: date }, endDate: { gte: date } },
    orderBy: { startDate: "asc" },
    select: { type: true, label: true, startDate: true, endDate: true },
  });
  return f ? { ...f, label: libelleFermeture(f.label) } : null;
}

export async function estJourFerme(organisationId: string, date: string): Promise<boolean> {
  const f = await fermetureLe(organisationId, date);
  return f !== null;
}

/** Prochaines fermetures à partir d'une date (incluses), triées. */
export async function prochainesFermetures(organisationId: string, du: string, limit = 20) {
  return db.jourFermeture.findMany({
    where: { organisationId, endDate: { gte: du } },
    orderBy: { startDate: "asc" },
    take: limit,
  });
}

export type BandeauFermeture = {
  type: string;
  label: string;
  startDate: string;
  endDate: string;
  /** AUJOURDHUI | DEMAIN | A_VENIR */
  quand: "AUJOURDHUI" | "DEMAIN" | "A_VENIR";
};

function addDaysStr(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Bandeau « école fermée » : fermeture du jour, de demain, ou à venir. */
export async function bandeauFermeture(organisationId: string, now: Date = new Date()): Promise<BandeauFermeture | null> {
  const today = dakarDateStr(now);
  const tomorrow = addDaysStr(today, 1);
  const upcoming = await prochainesFermetures(organisationId, today, 5);
  if (upcoming.length === 0) return null;
  const prochaine = upcoming[0]!;
  const aujourdhui = upcoming.find((f) => f.startDate <= today && f.endDate >= today);
  if (aujourdhui) return { type: aujourdhui.type, label: libelleFermeture(aujourdhui.label), startDate: aujourdhui.startDate, endDate: aujourdhui.endDate, quand: "AUJOURDHUI" };
  const demain = upcoming.find((f) => f.startDate <= tomorrow && f.endDate >= tomorrow);
  if (demain) return { type: demain.type, label: libelleFermeture(demain.label), startDate: demain.startDate, endDate: demain.endDate, quand: "DEMAIN" };
  return { type: prochaine.type, label: libelleFermeture(prochaine.label), startDate: prochaine.startDate, endDate: prochaine.endDate, quand: "A_VENIR" };
}

/** Précharge les jours fériés fixes du Sénégal pour les années scolaires en cours. */
export async function seedFermeturesFeries(organisationId: string, userId: string | null): Promise<number> {
  const now = new Date();
  const years = [now.getUTCFullYear(), now.getUTCFullYear() + 1];
  let created = 0;
  for (const y of years) {
    for (const f of FERIES_FIXES_SENEGAL) {
      const date = `${y}-${String(f.month).padStart(2, "0")}-${String(f.day).padStart(2, "0")}`;
      const exists = await db.jourFermeture.findFirst({
        where: { organisationId, label: f.label, startDate: date },
        select: { id: true },
      });
      if (exists) continue;
      await db.jourFermeture.create({
        data: {
          organisationId,
          type: "FERIE",
          label: f.label,
          startDate: date,
          endDate: date,
          createdByUserId: userId,
        },
      });
      created += 1;
    }
  }
  return created;
}

// ═════════════════════════════════════════════════════════════
// CAMÉLÉON — modes de la carte + urgence
// ═════════════════════════════════════════════════════════════

export type ModeCarte = "ECOLE" | "CAMELEON" | "SECOURS" | "DESACTIVE";

export type UrgenceInfo = {
  contactNom: string | null;
  contactPhone: string | null;
  contactRelation: string | null;
  source: "PARENT" | "ECOLE"; // parent autorisé, sinon école/astreinte
};

/** Heure limite caméléon en minutes depuis minuit (fermeture + délai de bascule). */
export function deadlineCarteMin(schedule: Pick<ScheduleState, "fermetureMin" | "delaiBasculeMin">): number {
  return schedule.fermetureMin + schedule.delaiBasculeMin;
}

/**
 * État caméléon d'un élève pour la carte publique :
 * - urgenceActive (manuel ou auto) → CAMELEON
 * - pendant les cours → ECOLE
 * - après l'heure limite sans scan de sortie (EXIT/BUS accepté) → CAMELEON auto
 * - sinon → SECOURS (contacts de récupération habituels)
 */
export async function etatCameleonEleve(
  eleveId: string,
  organisationId: string,
  schedule: ScheduleState,
  now: Date = new Date()
): Promise<{ mode: Exclude<ModeCarte, "DESACTIVE">; auto: boolean }> {
  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    select: { urgenceActive: true },
  });
  if (eleve?.urgenceActive) return { mode: "CAMELEON", auto: false };

  const today = dakarDateStr(now);
  const { hour, minute } = dakarHourMinute(now);
  const nowMin = hour * 60 + minute;
  const closedToday = await estJourFerme(organisationId, today);
  const jourOuvertEcole = schedule.jourOuvert && !closedToday;

  if (jourOuvertEcole && nowMin >= deadlineCarteMin(schedule)) {
    // Après l'heure limite : l'enfant doit avoir été scanné à la sortie
    // (école EXIT, descente du bus, cantine tardive comprise via EXIT).
    const { start, end } = dayBoundsLocal(today);
    const sortie = await db.scans.findFirst({
      where: {
        organisationId,
        sujetId: eleveId,
        sujetType: "ELEVE",
        direction: { in: ["EXIT", "BUS"] },
        result: "ACCEPTED",
        serverTime: { gte: start, lt: end },
      },
      select: { id: true },
    });
    if (!sortie) return { mode: "CAMELEON", auto: true };
  }

  if (schedule.modeEcole && jourOuvertEcole) return { mode: "ECOLE", auto: false };
  return { mode: "SECOURS", auto: false };
}

function dayBoundsLocal(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00.000+00:00`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start, end };
}

/** Coupe le mode urgence dès qu'un scan de l'enfant arrive (école / bus / cantine). */
export async function desactiverUrgenceSiActive(eleveId: string, raison: "SCAN" | "PARENT" = "SCAN"): Promise<boolean> {
  const eleve = await db.eleve.findUnique({ where: { id: eleveId }, select: { id: true, urgenceActive: true } });
  if (!eleve?.urgenceActive) return false;
  await db.eleve.update({ where: { id: eleveId }, data: { urgenceActive: false, urgenceSource: null, urgenceActiveAt: null } });
  if (raison === "PARENT") {
    // Journal : confirmation parent « Mon enfant est rentré ».
    await journaliserEvenementCarte({
      organisationId: (await db.eleve.findUnique({ where: { id: eleveId }, select: { organisationId: true } }))?.organisationId ?? "",
      eleveId,
      personName: "",
      direction: "URGENCE_FIN",
      method: "MANUEL",
    }).catch(() => undefined);
  }
  return true;
}

/** Déclenche le mode urgence manuellement (parent ou école). */
export async function activerUrgenceManuelle(eleveId: string, source: "AUTO" | "PARENT" = "PARENT"): Promise<boolean> {
  const eleve = await db.eleve.findUnique({ where: { id: eleveId }, select: { urgenceActive: true } });
  if (eleve?.urgenceActive) return false;
  await db.eleve.update({
    where: { id: eleveId },
    data: { urgenceActive: true, urgenceSource: source, urgenceActiveAt: new Date() },
  });
  return true;
}

/** Anti-abus : regroupe les alertes si la même carte est scannée en rafale. */
const ANTI_ABUS_FENETRE_MS = 10 * 60 * 1000;

/**
 * Alerte immédiate « Carte de [prénom] scannée à [heure] » au parent désigné
 * et à l'école, AVANT même que la personne clique sur un bouton. La position
 * partagée arrive avec l'alerte. Premier scan : toujours alerté ; scans
 * répétés dans la fenêtre : regroupés (journalisés quand même).
 */
export async function alerteScanUrgence(
  organisationId: string,
  eleveId: string,
  position: { lat: number; lng: number } | null
): Promise<{ alerted: boolean; grouped: boolean }> {
  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    select: { firstName: true, lastName: true, urgenceActive: true, classe: { select: { name: true } }, organisation: { select: { name: true } } },
  });
  if (!eleve) return { alerted: false, grouped: false };

  const heure = formatHHhMM(new Date());
  const posLabel = position ? ` — position : https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}` : "";

  // Journal infalsifiable : heure serveur, mode de la carte, position si partagée.
  await appendScan({
    organisationId,
    sujetType: "ELEVE",
    sujetId: eleveId,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    direction: "URGENCE_SCAN",
    method: "QR_STATIQUE",
    gpsLat: position?.lat ?? null,
    gpsLng: position?.lng ?? null,
    geoOk: position ? true : null,
    result: "ACCEPTED",
    reason: position ? "position partagée" : "scan carte caméléon",
  }).catch(() => undefined);

  // Anti-abus (règle 8) : la même carte scannée en rafale → alertes regroupées,
  // mais LE PREMIER SCAN alerte toujours (fenêtre stockée hors de l'élève).
  const stateKey = `cameleon-alert-${eleveId}`;
  const state = await db.sweepState.findUnique({ where: { key: stateKey } });
  if (state && Date.now() - state.lastRun.getTime() < ANTI_ABUS_FENETRE_MS) {
    return { alerted: false, grouped: true };
  }
  await db.sweepState.upsert({
    where: { key: stateKey },
    create: { key: stateKey, lastRun: new Date() },
    update: { lastRun: new Date() },
  });

  const titre = `Carte de ${eleve.firstName} scannée à ${heure}`;
  const body = `${eleve.organisation.name} — la carte caméléon de ${eleve.firstName} (${eleve.classe.name}) vient d'être scannée à ${heure}.${posLabel ? " Une position a été partagée par la personne qui l'a scannée." : " La personne n'a (pas encore) partagé sa position."} Contactez-la via les boutons de la carte ou appelez-la.`;

  const tuteurs = await db.tuteur.findMany({
    where: { eleveId },
    select: { userId: true, phone: true, name: true },
  });
  const userIds = [...new Set(tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v)))];
  if (userIds.length > 0) {
    await notifyUsers({ userIds, title: titre, body, type: "CHILD_HOME", push: true }).catch(() => undefined);
  }
  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0) {
    await notifyUsers({ userIds: directeurs.map((d) => d.userId), title: `École — ${titre}`, body, type: "CHILD_HOME", push: true }).catch(() => undefined);
  }
  // Tuteurs sans compte : canal WhatsApp direct (le contact doit être immédiat).
  const { notifyTuteursWhatsApp } = await import("@/core/school");
  await notifyTuteursWhatsApp(eleveId, `${titre}${posLabel}`).catch(() => undefined);

  return { alerted: true, grouped: false };
}

/** Ligne de journal scellée pour un événement de déclaration / vocal / accusé. */
export async function journaliserEvenementCarte({
  organisationId,
  eleveId,
  personName,
  direction,
  method,
  uniteId = null,
}: {
  organisationId: string;
  eleveId: string;
  personName: string;
  direction: string; // DECLARATION | DECLARATION_VUE | DECLARATION_ANNULEE | VOCAL | URGENCE_FIN
  method: string;
  uniteId?: string | null;
}): Promise<void> {
  await appendScan({
    organisationId,
    uniteId,
    sujetType: "ELEVE",
    sujetId: eleveId,
    personName: personName || "—",
    direction,
    method,
    result: "ACCEPTED",
  }).catch(() => undefined);
}

// ═════════════════════════════════════════════════════════════
// SWEEP caméléon — activation auto après l'heure limite + notification
// veille de fermeture (intégré au sweep principal).
// ═════════════════════════════════════════════════════════════

export async function sweepCameleon(now: Date = new Date()): Promise<void> {
  try {
    const today = dakarDateStr(now);
    const { hour, minute } = dakarHourMinute(now);
    const nowMin = hour * 60 + minute;

    // 1) Notification la veille du PREMIER jour d'une fermeture (pas de rappel
    //    quotidien pendant une période de vacances — une seule notification).
    const demain = addDaysStr(today, 1);
    const fermeturesDemain = await db.jourFermeture.findMany({
      where: { startDate: demain, organisation: { type: "SCHOOL", status: "ACTIVE" } },
      select: { organisationId: true, label: true, type: true, startDate: true },
    });
    for (const f of fermeturesDemain) {
      const stateKey = `school-fermeture-veille-${f.organisationId}-${f.startDate}`;
      const state = await db.sweepState.findUnique({ where: { key: stateKey } });
      if (state && dakarDateStr(state.lastRun) === today) continue;
      await db.sweepState.upsert({ where: { key: stateKey }, create: { key: stateKey, lastRun: now }, update: { lastRun: now } });
      const membres = await db.membreOrganisation.findMany({
        where: { organisationId: f.organisationId, status: "ACTIVE", role: { in: ["PARENT", "DIRECTEUR", "ENSEIGNANT"] } },
        select: { userId: true },
      });
      if (membres.length > 0) {
        await notifyUsers({
          userIds: membres.map((m) => m.userId),
          title: `École fermée demain — ${f.label}`,
          body: `L'école est fermée demain (${f.label}) : pas de classe, pas de cantine, pas de bus. Reprise normale le lendemain.`,
          type: "INFO",
          push: true,
        }).catch(() => undefined);
      }
    }

    // 2) Activation auto du mode urgence après l'heure limite.
    const orgs = await db.organisation.findMany({
      where: { type: "SCHOOL", status: "ACTIVE" },
      select: { id: true, config: true },
    });
    for (const org of orgs) {
      if (await estJourFerme(org.id, today)) continue;
      // Heure limite : fermeture du jour (config org) + délai de bascule.
      const cfg = parseOrgConfig(org.config);
      const isoDay = String(dakarDayOfWeek(now));
      const jourCfg = cfg.horairesEcole?.jours?.[isoDay];
      const fermetureMin = parseHHMM(jourCfg?.fermeture) ?? (cfg.horaires?.finClasseHour ?? 17) * 60;
      const delai = typeof cfg.horairesEcole?.delaiBasculeMin === "number" ? cfg.horairesEcole.delaiBasculeMin : 30;
      const deadline = fermetureMin + delai;
      if (nowMin < deadline || jourCfg?.ouvert === false) continue;

      const actifs = await db.eleve.findMany({
        where: { organisationId: org.id, statut: "ACTIF", urgenceActive: false },
        select: { id: true },
      });
      if (actifs.length === 0) continue;
      const { start, end } = dayBoundsLocal(today);
      const sortis = await db.scans.findMany({
        where: {
          organisationId: org.id,
          sujetType: "ELEVE",
          sujetId: { in: actifs.map((a) => a.id) },
          direction: { in: ["EXIT", "BUS"] },
          result: "ACCEPTED",
          serverTime: { gte: start, lt: end },
        },
        select: { sujetId: true },
      });
      const sortisSet = new Set(sortis.map((s) => s.sujetId));
      const perdus = actifs.filter((a) => !sortisSet.has(a.id));
      if (perdus.length === 0) continue;
      await db.eleve.updateMany({
        where: { id: { in: perdus.map((p) => p.id) } },
        data: { urgenceActive: true, urgenceSource: "AUTO", urgenceActiveAt: now },
      });

      // 3) Coupure auto : urgence active mais l'enfant a fini par être scanné.
      const urgents = await db.eleve.findMany({
        where: { organisationId: org.id, statut: "ACTIF", urgenceActive: true },
        select: { id: true },
      });
      if (urgents.length > 0) {
        const sortisApres = await db.scans.findMany({
          where: {
            organisationId: org.id,
            sujetType: "ELEVE",
            sujetId: { in: urgents.map((u) => u.id) },
            direction: { in: ["ENTRY", "EXIT", "BUS", "CANTINE"] },
            result: "ACCEPTED",
            serverTime: { gte: new Date(now.getTime() - 6 * 3600_000) },
          },
          select: { sujetId: true, serverTime: true },
        });
        const scansSet = new Set(sortisApres.filter((s) => s.serverTime.getTime() > now.getTime() - 6 * 3600_000).map((s) => s.sujetId));
        const aCouper = urgents.filter((u) => scansSet.has(u.id));
        if (aCouper.length > 0) {
          await db.eleve.updateMany({
            where: { id: { in: aCouper.map((u) => u.id) } },
            data: { urgenceActive: false, urgenceSource: null, urgenceActiveAt: null },
          });
        }
      }
    }
  } catch (e) {
    console.error("[sweep] Caméléon échoué:", e);
  }
}

