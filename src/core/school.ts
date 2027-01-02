// ─────────────────────────────────────────────────────────────
// CORE — Module Smart School
// Helpers partagés du module école : horaires Dakar, état du jour,
// codes de carte, audio vocal, carte QR publique caméléon, sweep alertes.
// Règle d'or : l'élève n'a PAS de compte — la carte QR (carteCode) est son
// identité ; le parent est un User lié via Tuteur.userId.
// ─────────────────────────────────────────────────────────────
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { db } from "@/lib/db";
import { notifyUsers } from "@/lib/notify";
import { sortieActivePourEleve } from "@/core/sorties";
import { membreUserIdsOfOrg, parseOrgConfig } from "@/core/org";
import { DAKAR_TZ, dakarHourMinute, dakarDateStr, formatHHhMM, dakarDayOfWeek, parseHHMM, minutesToHHMM, dayBounds } from "@/core/time-dakar";
import { estJourFerme, etatCameleonEleve, fermetureLe } from "@/core/cameleon";

// Helpers temps Dakar extraits dans time-dakar.ts (ré-exportés pour compat).
export { DAKAR_TZ, dakarHourMinute, dakarDateStr, formatHHhMM, dakarDayOfWeek, parseHHMM, minutesToHHMM, dayBounds } from "@/core/time-dakar";

/** Alphabet sans caractères ambigus (même convention que le core organisations). */
export const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const AUDIO_MAX_BYTES = 3 * 1024 * 1024; // 3 Mo
export const AUDIO_MAX_SEC = 180; // 3 minutes

/** Garde-fou anti « tous les parents dans un même compte » : un même numéro de
 * téléphone ne peut couvrir que ce nombre de fiches tuteur (cas légitime : le
 * même parent pour plusieurs enfants). Au-delà : refus explicite à la création. */
export const MAX_TUTEURS_PAR_NUMERO = 4;

export type SortieMode = "TUTEUR_REQUIS" | "AUTONOME";

export type HoraireClasse = { ouverture?: string | null; fermeture?: string | null };

export type ClasseDetails = { niveau?: string | null; sortieMode?: SortieMode; horaires?: HoraireClasse | null };

// ─────────────────────────────────────────────────────────────
// Divers helpers métier
// ─────────────────────────────────────────────────────────────

export function randomChars(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHANUM.charAt(Math.floor(Math.random() * ALPHANUM.length));
  return out;
}

export function parseClasseDetails(details: string | null | undefined): ClasseDetails {
  try {
    const parsed = JSON.parse(details || "{}") as Partial<ClasseDetails>;
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
}

/** Mode de sortie d'une classe — défaut TUTEUR_REQUIS (sécurité maximale). */
export function sortieModeOfClasse(classe: { details: string } | null | undefined): SortieMode {
  const mode = parseClasseDetails(classe?.details).sortieMode;
  return mode === "AUTONOME" ? "AUTONOME" : "TUTEUR_REQUIS";
}

export const RELATION_LABELS: Record<string, string> = {
  PERE: "Père",
  MERE: "Mère",
  TUTEUR: "Tuteur",
  AUTRE: "Autre",
};

export function relationLabel(relation: string): string {
  return RELATION_LABELS[relation] ?? relation;
}

/** Chiffres uniquement (pour les liens wa.me). */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

/** Génère un carteCode unique « ELV-XXXXXX » (6 caractères sans ambiguïté). */
export async function generateUniqueCarteCode(): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const code = `ELV-${randomChars(6)}`;
    const exists = await db.eleve.findUnique({ where: { carteCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error("Impossible de générer un code de carte unique");
}

// ─────────────────────────────────────────────────────────────
// État du jour d'un élève (à partir du journal unifié « scans »)
// ─────────────────────────────────────────────────────────────

export type JourEleve = {
  entreeAt: Date | null;
  sortieAt: Date | null;
  declareAbsence: boolean;
  motifAbsence: string | null;
};


/**
 * État du jour pour un lot d'élèves : dernière entrée ACCEPTED, dernière sortie
 * ACCEPTED, absence déclarée. 3 requêtes seulement (scans ENTRY/EXIT + absences).
 */
export async function jourStateForEleves(
  organisationId: string,
  eleveIds: string[],
  date: string
): Promise<Map<string, JourEleve>> {
  const map = new Map<string, JourEleve>();
  if (eleveIds.length === 0) return map;
  for (const id of eleveIds) {
    map.set(id, { entreeAt: null, sortieAt: null, declareAbsence: false, motifAbsence: null });
  }
  const { start, end } = dayBounds(date);
  const scans = await db.scans.findMany({
    where: {
      organisationId,
      sujetType: "ELEVE",
      sujetId: { in: eleveIds },
      direction: { in: ["ENTRY", "EXIT"] },
      result: "ACCEPTED",
      serverTime: { gte: start, lt: end },
    },
    select: { sujetId: true, direction: true, serverTime: true },
    orderBy: { serverTime: "asc" },
  });
  for (const s of scans) {
    const state = map.get(s.sujetId);
    if (!state) continue;
    if (s.direction === "ENTRY") state.entreeAt = s.serverTime;
    else state.sortieAt = s.serverTime;
  }
  const absences = await db.declarationAbsence.findMany({
    where: { eleveId: { in: eleveIds }, date },
    select: { eleveId: true, motif: true },
  });
  for (const a of absences) {
    const state = map.get(a.eleveId);
    if (!state) continue;
    state.declareAbsence = true;
    state.motifAbsence = a.motif;
  }
  return map;
}

/** Statut temps réel d'un élève pour le dashboard. */
export function statutDuJour(j: JourEleve): "ABSENT" | "PRESENT" | "SORTI" {
  if (j.entreeAt && (!j.sortieAt || j.sortieAt < j.entreeAt)) return "PRESENT";
  if (j.entreeAt && j.sortieAt && j.sortieAt >= j.entreeAt) return "SORTI";
  return "ABSENT";
}

// ─────────────────────────────────────────────────────────────
// Emplois du temps école (1.6) — jour par jour, par classe, délai de bascule.
// Priorité : horaires de la CLASSE > horaires du jour de l'ORGANISATION >
// anciens horaires globaux (debutClasseHour/finClasseHour) > défaut 8h-17h.
// ─────────────────────────────────────────────────────────────

export type ScheduleState = {
  jourOuvert: boolean;
  ouvertureMin: number; // minutes depuis minuit
  fermetureMin: number;
  delaiBasculeMin: number; // grâce après fermeture avant bascule QR en mode secours
  nowMin: number;
  /** true → le QR affiche la fiche école ; false → fiche de secours (hors horaires). */
  modeEcole: boolean;
  source: "CLASSE" | "ORGANISATION" | "DEFAUT";
};

type ScheduleInputs = {
  orgConfig: ReturnType<typeof parseOrgConfig>;
  classeDetails?: string | null;
  now?: Date;
};

/** État des horaires effectifs pour un élève (sa classe, son école, maintenant). */
export function scheduleStateFor({ orgConfig, classeDetails, now = new Date() }: ScheduleInputs): ScheduleState {
  const { hour, minute } = dakarHourMinute(now);
  const nowMin = hour * 60 + minute;
  const isoDay = String(dakarDayOfWeek(now));
  const delaiBasculeMin =
    typeof orgConfig.horairesEcole?.delaiBasculeMin === "number" && orgConfig.horairesEcole.delaiBasculeMin >= 0
      ? Math.min(orgConfig.horairesEcole.delaiBasculeMin, 720)
      : 30;

  // 1) Horaires spécifiques de la classe
  const classe = parseClasseDetails(classeDetails).horaires;
  if (classe && parseHHMM(classe.ouverture) !== null && parseHHMM(classe.fermeture) !== null) {
    const ouvertureMin = parseHHMM(classe.ouverture) as number;
    const fermetureMin = parseHHMM(classe.fermeture) as number;
    return {
      jourOuvert: true,
      ouvertureMin,
      fermetureMin,
      delaiBasculeMin,
      nowMin,
      modeEcole: nowMin >= ouvertureMin && nowMin < fermetureMin + delaiBasculeMin,
      source: "CLASSE",
    };
  }

  // 2) Emploi du temps de l'organisation pour ce jour de la semaine
  const jour = orgConfig.horairesEcole?.jours?.[isoDay];
  if (jour) {
    const ouvert = jour.ouvert !== false;
    const ouvertureMin = parseHHMM(jour.ouverture) ?? 8 * 60;
    const fermetureMin = parseHHMM(jour.fermeture) ?? 17 * 60;
    return {
      jourOuvert: ouvert,
      ouvertureMin,
      fermetureMin,
      delaiBasculeMin,
      nowMin,
      modeEcole: ouvert && nowMin >= ouvertureMin && nowMin < fermetureMin + delaiBasculeMin,
      source: "ORGANISATION",
    };
  }

  // 3) Ancienne config globale (debutClasseHour/finClasseHour) puis défaut 8h-17h.
  // Sans emploi du temps configuré, l'école est fermée le week-end — une école
  // ouvrant le samedi le configure explicitement (Paramètres → Horaires).
  const ouvertureMin = (orgConfig.horaires?.debutClasseHour ?? 8) * 60;
  const fermetureMin = (orgConfig.horaires?.finClasseHour ?? 17) * 60;
  const jourOuvert = isoDay !== "6" && isoDay !== "7"; // 6=samedi, 7=dimanche
  return {
    jourOuvert,
    ouvertureMin,
    fermetureMin,
    delaiBasculeMin,
    nowMin,
    modeEcole: jourOuvert && nowMin >= ouvertureMin && nowMin < fermetureMin + delaiBasculeMin,
    source: "DEFAUT",
  };
}

// ─────────────────────────────────────────────────────────────
// Audio vocal (messagerie) — fichiers écrits sur disque, servis par /api/audio
// ─────────────────────────────────────────────────────────────

export function audioDir(): string {
  return process.env.NODE_ENV === "production"
    ? "/app/data/audio"
    : path.join(process.cwd(), "db", "audio");
}

/**
 * Enregistre un blob audio (webm/opus) et retourne l'URL de service.
 * Limite : 3 Mo. Retourne null si invalide.
 */
export async function saveAudio(file: Blob): Promise<{ fileUrl: string; filename: string } | null> {
  if (!file || file.size <= 0 || file.size > AUDIO_MAX_BYTES) return null;
  const dir = audioDir();
  await mkdir(dir, { recursive: true });
  const filename = `audio-${Date.now()}-${randomChars(8)}.webm`;
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, filename), buffer);
  return { fileUrl: `/api/audio/${filename}`, filename };
}

/** Lit un fichier audio du dossier autorisé (protection path traversal). */
export async function readAudioFile(filename: string): Promise<Buffer | null> {
  if (!/^[A-Za-z0-9._-]+$/.test(filename) || filename.includes("..") || !filename.endsWith(".webm")) {
    return null;
  }
  try {
    return await readFile(path.join(audioDir(), filename));
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// Carte QR caméléon publique (/e/<carteCode>) — SANS authentification
// Pendant les cours : fiche école. Hors horaires : fiche de secours tuteurs.
// Aucune donnée sensible : prénom seulement, zone (neighborhood), jamais l'adresse.
// ─────────────────────────────────────────────────────────────

export type PublicJour = {
  entreeAt: string | null;
  sortieAt: string | null;
  declareAbsence: boolean;
};

export type PublicEleveData = {
  mode: "ECOLE" | "CAMELEON" | "SECOURS" | "DESACTIVE";
  org: {
    name: string;
    logo: string | null;
    neighborhood: string | null;
    themePrimary: string;
    phone: string | null;
    /** Numéro d'astreinte école : contact caméléon quand le parent n'est pas autorisé. */
    astreintePhone: string | null;
  };
  eleve: { firstName: string; classeName: string; anneeLabel: string | null; photoUrl: string | null; allergies: string | null; sexe: string } | null;
  jour: { entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; motifAbsence: string | null } | null;
  jourLabel: string | null;
  /** Jour férié / vacances / fermeture : bandeau affiché à la place de l'état du jour. */
  ferme: { type: string; label: string } | null;
  /** Fiche de secours (hors horaires) : contacts des parents + WhatsApp prérempli. */
  tuteurs: { name: string; phone: string; relation: string }[];
  /** Mode caméléon : contact direct (parent autorisé) sinon null → contact école. */
  urgenceContact: { name: string; phone: string; relation: string } | null;
  /** Parent principal (tuteur principal doté d'un numéro) : appel, WhatsApp
   *  et position GPS de la fiche publique. Null → repli sur le numéro de
   *  l'école (« Appeler l'école », jamais de fiche sans moyen de contact). */
  parentContact: { name: string; phone: string } | null;
  /** Sortie scolaire EN COURS (départ confirmé, retour non confirmé ni
   *  atteint) : la fiche bascule — enseignant en contact principal. */
  sortie: {
    id: string;
    lieu: string;
    retourPrevuLabel: string;
    enseignantNom: string;
    enseignantPhone: string;
    enseignantWhatsapp: string;
  } | null;
  /** Heures effectives utilisées pour la bascule (affichées en mode école). */
  horaires: { ouverture: string; fermeture: string; bascule: string; source: ScheduleState["source"] } | null;
  /** État du jour : texte neutre, sans accord de genre — la carte est aussi
   *  utilisée hors de l'école (week-end, famille, amis). Affiché sous les
   *  boutons d'action, aucun numéro personnel n'apparaît sur la fiche. */
  etatJour: {
    type: "FERMETURE" | "WEEKEND" | "AUCUN_POINTAGE" | "A_LECOLE" | "SORTIE" | "ABSENCE_DECLAREE";
    texte: string;
  } | null;
};

function jourLabelFor(j: PublicJour, duringClass: boolean): string {
  const entreePending = j.entreeAt && (!j.sortieAt || j.sortieAt < j.entreeAt);
  if (duringClass) {
    // Priorité aux scans réels : la déclaration n'écrase jamais une présence enregistrée.
    if (entreePending && j.entreeAt) return `entré à ${formatHHhMM(new Date(j.entreeAt))}`;
    if (j.entreeAt && j.sortieAt) return `entré à ${formatHHhMM(new Date(j.entreeAt))}, sorti à ${formatHHhMM(new Date(j.sortieAt))}`;
    if (j.declareAbsence) return "absence déclarée aujourd'hui";
    return "pas encore arrivé";
  }
  if (entreePending && j.entreeAt) return `encore à l'école, entré à ${formatHHhMM(new Date(j.entreeAt))}`;
  if (j.sortieAt && j.entreeAt && j.sortieAt >= j.entreeAt) return `sorti de l'école à ${formatHHhMM(new Date(j.sortieAt))}`;
  if (j.declareAbsence) return "absence déclarée aujourd'hui";
  return "aucun passage enregistré aujourd'hui";
}

/** Données publiques d'une carte élève — caméléon : ECOLE / CAMELEON / SECOURS. */
export async function getPublicEleveData(code: string, now: Date = new Date()): Promise<PublicEleveData | null> {
  const clean = code.trim().toUpperCase();
  if (!/^ELV-[A-Z0-9]{4,10}$/.test(clean)) return null;
  const eleve = await db.eleve.findUnique({
    where: { carteCode: clean },
    include: {
      classe: { select: { name: true, details: true } },
      annee: { select: { label: true } },
      organisation: true,
      tuteurs: true,
    },
  });
  if (!eleve) return null;

  const cfg = parseOrgConfig(eleve.organisation.config);
  const base = {
    org: {
      name: eleve.organisation.name,
      logo: eleve.organisation.logo,
      neighborhood: eleve.organisation.neighborhood,
      themePrimary: cfg.theme?.primary ?? "#14532D",
      phone: cfg.contact?.phone ?? null,
      astreintePhone: cfg.contact?.urgencePhone ?? cfg.contact?.phone ?? null,
    },
  };

  // Carte désactivée par la direction : aucune information sur l'élève.
  if (!eleve.carteActive || eleve.statut !== "ACTIF") {
    return {
      mode: "DESACTIVE",
      ...base,
      eleve: null,
      jour: null,
      jourLabel: null,
      ferme: null,
      tuteurs: [],
      urgenceContact: null,
      parentContact: null,
      sortie: null,
      horaires: null,
      etatJour: null,
    };
  }

  const schedule = scheduleStateFor({ orgConfig: cfg, classeDetails: eleve.classe.details, now });

  const today = dakarDateStr(now);
  const jour = await jourStateForEleves(eleve.organisationId, [eleve.id], today);
  const state = jour.get(eleve.id) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motifAbsence: null };
  const publicJour: PublicJour = {
    entreeAt: state.entreeAt ? state.entreeAt.toISOString() : null,
    sortieAt: state.sortieAt ? state.sortieAt.toISOString() : null,
    declareAbsence: state.declareAbsence,
  };

  // Calendrier : jour fermé (férié, vacances, fermeture exceptionnelle).
  const fermeture = await fermetureLe(eleve.organisationId, today);
  const ferme = fermeture ? { type: fermeture.type, label: fermeture.label } : null;

  // Mode caméléon : urgence active (auto ou parent) PRIORITAIRE, puis heures
  // de classe, puis bascule auto après l'heure limite sans sortie, puis secours.
  const cameleon = await etatCameleonEleve(eleve.id, eleve.organisationId, schedule, now);
  let mode: PublicEleveData["mode"];
  if (cameleon.mode === "CAMELEON") mode = "CAMELEON";
  else if (ferme) mode = "ECOLE"; // jour fermé : fiche école + bandeau « école fermée »
  else mode = cameleon.mode; // ECOLE pendant les cours, SECOURS sinon

  // Contact caméléon : le parent désigné ayant autorisé l'affichage, sinon l'école.
  const autorises = eleve.tuteurs
    .filter((t) => t.urgenceContact && t.peutRecuperer)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const urgenceContact = autorises[0]
    ? { name: autorises[0].name, phone: autorises[0].phone, relation: relationLabel(autorises[0].relation) }
    : null;

  const tuteurs = mode === "SECOURS" ? eleve.tuteurs.filter((t) => t.peutRecuperer).map((t) => ({ name: t.name, phone: t.phone, relation: relationLabel(t.relation) })) : [];

  // Parent principal de la fiche publique (tous les modes) : le tuteur
  // principal en premier, sinon le premier tuteur doté d'un numéro.
  const parentPrincipal = [...eleve.tuteurs]
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
    .find((t) => t.phone.replace(/\D/g, "").length >= 8);
  const parentContact = parentPrincipal
    ? { name: parentPrincipal.name, phone: parentPrincipal.phone }
    : null;

  // Sortie scolaire en cours (départ confirmé) : bascule de la fiche —
  // l'enseignant devient le contact principal, les parents restent
  // joignables en second. Hors sortie ou élève non participant : null.
  const sortie = (await sortieActivePourEleve(eleve.organisationId, eleve.id, now)) ?? null;

  // État du jour — textes neutres (sans accord de genre), affichés sous les
  // boutons d'action de la fiche publique. Un jour de classe : les scans
  // réels priment sur la déclaration ; week-end et fermetures : horaire
  // scolaire suspendu. Jamais de « pas encore arrivé » — la carte est aussi
  // utilisée hors de l'école (week-end, famille, amis).
  let etatJour: PublicEleveData["etatJour"];
  if (ferme) {
    etatJour = { type: "FERMETURE", texte: `Hors temps scolaire, ${ferme.label}` };
  } else if (!schedule.jourOuvert) {
    etatJour = { type: "WEEKEND", texte: "Hors temps scolaire" };
  } else if (state.entreeAt && (!state.sortieAt || state.sortieAt < state.entreeAt)) {
    etatJour = { type: "A_LECOLE", texte: `À l'école depuis ${formatHHhMM(state.entreeAt)}` };
  } else if (state.sortieAt) {
    etatJour = { type: "SORTIE", texte: `Sortie de l'école à ${formatHHhMM(state.sortieAt)}` };
  } else if (state.declareAbsence) {
    etatJour = { type: "ABSENCE_DECLAREE", texte: "Absence déclarée par la famille" };
  } else {
    etatJour = { type: "AUCUN_POINTAGE", texte: "Aucun pointage à l'école aujourd'hui" };
  }

  return {
    mode,
    ...base,
    eleve: {
      firstName: eleve.firstName,
      classeName: eleve.classe.name,
      anneeLabel: eleve.annee?.label ?? null,
      photoUrl: eleve.photoUrl,
      allergies: eleve.allergies,
      sexe: eleve.sexe,
    },
    jour: { ...publicJour, motifAbsence: state.motifAbsence },
    jourLabel: jourLabelFor(publicJour, mode === "ECOLE"),
    ferme,
    tuteurs,
    urgenceContact,
    parentContact,
    sortie,
    horaires: {
      ouverture: minutesToHHMM(schedule.ouvertureMin),
      fermeture: minutesToHHMM(schedule.fermetureMin),
      bascule: minutesToHHMM(schedule.fermetureMin + schedule.delaiBasculeMin),
      source: schedule.source,
    },
    etatJour,
  };
}

// ─────────────────────────────────────────────────────────────
// Sweep école — alerte « élève non arrivé » (absence non justifiée)
// Déclenchement : passé un délai de tolérance après le début des cours
// (configurable, défaut 15 min) et sans justificatif parent, une alerte est
// créée (persistée dans alertes_non_arrive) ET notifiée aux parents + direction.
// Le parent la confirme en un clic depuis sa PWA (malade / en route / urgence),
// la direction suit son statut, et l'alerte se lève automatiquement quand
// l'entrée de l'élève est scannée.
// Clé SweepState : school-nonarrive-<orgId> (création gated 1×/jour).
// ─────────────────────────────────────────────────────────────

/** Motifs de déclaration anticipée « Prévenir l'école ». */
export const MOTIFS_DECLARATION_LABELS = {
  MALADE: "Enfant malade",
  RDV_MEDICAL: "Rendez-vous médical",
  RAISON_FAMILIALE: "Raison familiale",
  EN_ROUTE: "En route / Retard",
  URGENCE: "Urgence",
  AUTRE: "Autre",
} as const;

export const MOTIFS_DECLARATION = Object.keys(MOTIFS_DECLARATION_LABELS);

/** Motifs de confirmation parent (un clic depuis la PWA). */
export const MOTIFS_NON_ARRIVE = {
  MALADE: "Enfant malade",
  EN_ROUTE: "En route / Retard",
  URGENCE: "Urgence : l'enfant a quitté la maison",
} as const;

export type MotifNonArrive = keyof typeof MOTIFS_NON_ARRIVE;

export function motifNonArriveLabel(motif: string | null | undefined): string {
  if (motif && motif in MOTIFS_NON_ARRIVE) return MOTIFS_NON_ARRIVE[motif as MotifNonArrive];
  return motif ?? "";
}

/** Délai de tolérance (minutes après le début des cours) — défaut 15, borné 0-120. */
export function toleranceNonArrive(cfg: ReturnType<typeof parseOrgConfig>): number {
  const v = cfg.alertes?.nonArriveToleranceMin;
  if (typeof v !== "number" || !Number.isFinite(v)) return 15;
  return Math.max(0, Math.min(120, Math.round(v)));
}

/** Tolérance de RETARD (règle 15) : entrée scannée après début des cours +
 *  tolérance = statut « En retard ». Défaut 15 min, borné 0-120. */
export function toleranceRetard(cfg: ReturnType<typeof parseOrgConfig>): number {
  const v = cfg.horaires?.toleranceRetardMin;
  if (typeof v !== "number" || !Number.isFinite(v)) return 15;
  return Math.max(0, Math.min(120, Math.round(v)));
}

/** Début des cours effectif de l'école (minutes depuis minuit, Dakar). */
export function debutClasseMin(cfg: ReturnType<typeof parseOrgConfig>): number {
  return (
    (cfg.horaires?.debutClasseHour ?? 8) * 60 + (cfg.horaires?.debutClasseMinute ?? 0)
  );
}

/** Fin des cours effective de l'école (minutes depuis minuit, Dakar). */
export function finClasseMin(cfg: ReturnType<typeof parseOrgConfig>): number {
  return (cfg.horaires?.finClasseHour ?? 17) * 60 + (cfg.horaires?.finClasseMinute ?? 0);
}

// ─────────────────────────────────────────────────────────────
// STATUT D'UNE ENTRÉE SCANNÉE (bloc 2 — point 6/7) : une entrée validée par le
// vigile est classée À L'HEURE (vert), EN RETARD (jaune/orange, minutes
// calculées) ou HORS HORAIRE (orange — avant l'ouverture ou après la fermeture
// de l'école). Réutilise scheduleStateFor (horaires classe > école > défaut),
// debutClasseMin et toleranceRetard — aucune nouvelle source de vérité.
// ─────────────────────────────────────────────────────────────

export type StatutEntreeScan = "A_L_HEURE" | "RETARD" | "HORS_HORAIRE";

export type StatutEntreeResult = { statut: StatutEntreeScan; retardMin: number };

export function statutEntreeScan(
  cfg: ReturnType<typeof parseOrgConfig>,
  classeDetails?: string | null,
  now: Date = new Date()
): StatutEntreeResult {
  const s = scheduleStateFor({ orgConfig: cfg, classeDetails, now });
  // École fermée ce jour (emploi du temps organisation) ou scan avant
  // l'ouverture / après la fermeture → entrée hors horaire.
  if (!s.jourOuvert || s.nowMin < s.ouvertureMin || s.nowMin > s.fermetureMin) {
    return { statut: "HORS_HORAIRE", retardMin: 0 };
  }
  const retard = s.nowMin - (debutClasseMin(cfg) + toleranceRetard(cfg));
  if (retard > 0) return { statut: "RETARD", retardMin: retard };
  return { statut: "A_L_HEURE", retardMin: 0 };
}

/** Téléphone MASQUÉ pour l'écran du vigile (bloc 2 — point 12) :
 *  « +221 77 ••• •• 22 » — le numéro complet n'est JAMAIS envoyé au poste. */
export function maskPhoneFr(phone: string | null | undefined): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "—";
  const digits = raw.replace(/\D/g, "");
  let cc = "+221";
  let local = digits;
  if (digits.startsWith("221") && digits.length > 9) {
    local = digits.slice(3);
  } else {
    const m = raw.match(/^\+(\d{1,4})/);
    if (m?.[1]) {
      cc = `+${m[1]}`;
      local = digits.slice(m[1].length);
    }
  }
  if (local.length < 4) return `${cc} ••••`;
  return `${cc} ${local.slice(0, 2)} ••• •• ${local.slice(-2)}`;
}

/** Accord de genre pour les messages d'entrée/sortie (bloc 2 — point 15) :
 *  F → « e » (« arrivée », « récupérée »), M → « » (« arrivé », « récupéré »). */
export function accordF(sexe: string | null | undefined): string {
  return (sexe ?? "").toUpperCase() === "F" ? "e" : "";
}

/** Libellé de classe affichable : jamais « C1 » ou « C2 » — toujours « CI1 »,
 *  « CI2 » ; les autres noms (CP A, CE1 B, CM2 A…) sont conservés tels quels. */
export function libelleClasse(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  const m = n.match(/^C([1-9])$/i);
  if (m?.[1]) return `CI${m[1]}`;
  return n;
}

// ─────────────────────────────────────────────────────────────
// STATUT DÉTAILLÉ DU JOUR (règles 15/17/19) — affichage et compteurs.
//   PRESENT   : arrivé (à l'heure) et pas encore sorti
//   RETARD    : arrivé après début des cours + tolérance (retardMin calculé)
//   JUSTIFIEE : absence déclarée par les parents (aucune alerte non-arrivée)
//   ABSENT    : pas d'entrée, pas d'absence déclarée
//   SORTI     : entrée puis sortie enregistrées
// ─────────────────────────────────────────────────────────────

export type StatutJour = "PRESENT" | "RETARD" | "JUSTIFIEE" | "ABSENT" | "SORTI";

export type StatutJourDetail = {
  statut: StatutJour;
  retardMin: number; // minutes de retard (0 si pas en retard)
  heureEntree: string | null; // "7h52" (Dakar)
  heureSortie: string | null;
};

export function statutJourDetaille(
  j: JourEleve | undefined,
  orgConfig: ReturnType<typeof parseOrgConfig>,
  now: Date = new Date()
): StatutJourDetail {
  if (!j) {
    return { statut: "ABSENT", retardMin: 0, heureEntree: null, heureSortie: null };
  }
  const heureEntree = j.entreeAt ? formatHHhMM(j.entreeAt) : null;
  const heureSortie = j.sortieAt && j.entreeAt && j.sortieAt >= j.entreeAt ? formatHHhMM(j.sortieAt) : null;
  if (j.entreeAt && j.sortieAt && j.sortieAt >= j.entreeAt) {
    return { statut: "SORTI", retardMin: 0, heureEntree, heureSortie };
  }
  if (j.entreeAt) {
    const { hour, minute } = dakarHourMinute(j.entreeAt);
    const arriveMin = hour * 60 + minute;
    const retard = arriveMin - (debutClasseMin(orgConfig) + toleranceRetard(orgConfig));
    if (retard > 0) {
      return { statut: "RETARD", retardMin: retard, heureEntree, heureSortie: null };
    }
    return { statut: "PRESENT", retardMin: 0, heureEntree, heureSortie: null };
  }
  if (j.declareAbsence) {
    return { statut: "JUSTIFIEE", retardMin: 0, heureEntree: null, heureSortie: null };
  }
  return { statut: "ABSENT", retardMin: 0, heureEntree: null, heureSortie: null };
}

/** Libellés courts d'affichage (badges de présence — règle 6). */
export function statutJourLabel(d: StatutJourDetail): string {
  switch (d.statut) {
    case "PRESENT":
      return d.heureEntree ? `Présent — arrivée ${d.heureEntree}` : "Présent";
    case "RETARD":
      // Jamais de compteur de minutes brutes (ex : 446 min) : « En retard » ou l'heure d'arrivée.
      return d.heureEntree ? `En retard — arrivée ${d.heureEntree}` : "En retard";
    case "JUSTIFIEE":
      return "Absent excusé";
    case "SORTI":
      return d.heureSortie ? `Sorti à ${d.heureSortie}` : "Sorti";
    default:
      return "Non arrivé";
  }
}

/** Canal WhatsApp : message aux tuteurs d'un élève (Twilio WhatsApp, fallback SMS).
 *  Règle 16 : l'alerte non-arrivée part en push + WhatsApp ; règle 19 : les
 *  tuteurs SANS compte PWA reçoivent entrée/sortie par WhatsApp (onlyIds pour
 *  cibler uniquement ces tuteurs). Best-effort : jamais d'erreur bloquante. */
export async function notifyTuteursWhatsApp(
  eleveId: string,
  message: string,
  opts?: { onlyIds?: string[] }
): Promise<void> {
  try {
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId, ...(opts?.onlyIds?.length ? { id: { in: opts.onlyIds } } : {}) },
      select: { id: true, phone: true },
    });
    if (tuteurs.length === 0) return;
    const { isWhatsAppConfigured, sendWhatsApp, isSmsConfigured, sendSms } = await import("@/lib/whatsapp");
    for (const t of tuteurs) {
      try {
        if (isWhatsAppConfigured()) await sendWhatsApp(t.phone, message);
        else if (isSmsConfigured()) await sendSms(t.phone, message);
      } catch {
        // canal externe indisponible : on n'interrompt jamais un scan
      }
    }
  } catch (e) {
    console.error("[school] WhatsApp tuteurs échoué:", e);
  }
}

/**
 * Règle 19 (bloc 1) + bloc 2 point 8/16 — alerte d'entrée/sortie aux tuteurs
 * d'un élève, avec PREUVE renvoyée au vigile : comptes PWA (in-app + push) et
 * WhatsApp/SMS pour les tuteurs sans compte. Best-effort : jamais d'erreur
 * bloquante, mais `envoyee` reflète le résultat réel pour l'affichage
 * « 📲 [Nom] alerté(e) à [heure] » / « ⚠️ Alerte parent non envoyée ».
 */
export type AlerteParentProof = {
  envoyee: boolean;
  tuteur: string | null; // nom du tuteur principal
  heure: string; // heure Dakar de l'envoi
};

export async function notifierParentsScanEleve(
  eleveId: string,
  titre: string
): Promise<AlerteParentProof> {
  const heure = formatHHhMM(new Date());
  try {
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId },
      select: { id: true, userId: true, name: true, isPrimary: true },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    });
    const principal = tuteurs[0]?.name ?? null;
    let envoyee = false;
    const accountIds = tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v));
    if (accountIds.length > 0) {
      await notifyUsers({
        userIds: accountIds,
        title: titre,
        body: `${titre}. Message automatique SmartOne — heure horodatée par le serveur.`,
        type: "CHILD_HOME",
        push: true,
      });
      envoyee = true;
    }
    const sansCompte = tuteurs.filter((t) => !t.userId).map((t) => t.id);
    if (sansCompte.length > 0) {
      await notifyTuteursWhatsApp(eleveId, titre, { onlyIds: sansCompte });
      envoyee = true;
    }
    return { envoyee, tuteur: principal, heure };
  } catch (e) {
    console.error("[school] alerte parents échouée:", e);
    return { envoyee: false, tuteur: null, heure };
  }
}

/** Notifie tuteurs (avec compte) + direction d'un événement sur un élève. */
async function notifyAlerteParties(
  organisationId: string,
  eleveId: string,
  title: string,
  body: string
): Promise<void> {
  const tuteurs = await db.tuteur.findMany({
    where: { eleveId, userId: { not: null } },
    select: { userId: true },
  });
  const directeurIds = await membreUserIdsOfOrg(organisationId, ["DIRECTEUR"]);
  const userIds = [...new Set([...tuteurs.map((t) => t.userId as string), ...directeurIds])];
  if (userIds.length === 0) return;
  await notifyUsers({ userIds, title, body, type: "CHILD_HOME", push: true });
}

/**
 * Lève l'alerte « non arrivé » du jour d'un élève (arrivée scannée).
 * Appelé par la route de scan à chaque ENTRY acceptée ; retourne true si une
 * alerte ouverte a été fermée (message à afficher au vigile).
 */
export async function closeAlerteOnArrivee(
  organisationId: string,
  eleveId: string,
  date: string = dakarDateStr()
): Promise<boolean> {
  const alerte = await db.alerteNonArrive.findUnique({
    where: { eleveId_date: { eleveId, date } },
  });
  if (!alerte || alerte.statut !== "OUVERTE") return false;
  await db.alerteNonArrive.update({
    where: { id: alerte.id },
    data: { statut: "ARRIVEE", resolvedAt: new Date() },
  });
  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    select: { firstName: true, lastName: true, organisation: { select: { name: true } } },
  });
  await notifyAlerteParties(
    organisationId,
    eleveId,
    `${eleve?.firstName ?? "L'élève"} est arrivé à l'école`,
    `${eleve?.organisation.name ?? "L'école"} — entrée scannée à ${formatHHhMM(new Date())} : l'alerte « non arrivé » du jour est levée.`
  ).catch(() => undefined);
  return true;
}

export async function sweepSchoolAlerts(now: Date = new Date()): Promise<void> {
  try {
    const orgs = await db.organisation.findMany({ where: { type: "SCHOOL", status: "ACTIVE" }, select: { id: true, name: true, config: true } });
    for (const org of orgs) {
      // Calendrier des fermetures : jour férié / vacances / fermeture → aucune
      // alerte non-arrivée, aucun absent comptabilisé, aucun élève attendu.
      const todayCheck = dakarDateStr(now);
      if (await estJourFerme(org.id, todayCheck)) continue;
      const cfg = parseOrgConfig(org.config);
      // Heure limite d'alerte : configurée explicitement (alertes.nonArrive*) →
      // sinon début des cours du jour + délai de tolérance (défaut 15 min).
      let alertMin: number;
      if (typeof cfg.alertes?.nonArriveHour === "number") {
        alertMin = cfg.alertes.nonArriveHour * 60 + (cfg.alertes.nonArriveMinute ?? 30);
      } else {
        const jourCfg = cfg.horairesEcole?.jours?.[String(dakarDayOfWeek(now))];
        const ouverture = parseHHMM(jourCfg?.ouverture) ?? (cfg.horaires?.debutClasseHour ?? 8) * 60;
        alertMin = ouverture + toleranceNonArrive(cfg);
      }
      const { hour, minute } = dakarHourMinute(now);
      if (hour * 60 + minute < alertMin) continue;

      const today = dakarDateStr(now);
      const stateKey = `school-nonarrive-${org.id}`;
      const state = await db.sweepState.findUnique({ where: { key: stateKey } });
      const alreadyRunToday = Boolean(state && dakarDateStr(state.lastRun) === today);

      // ── Création des alertes (une seule fois par jour, à l'heure limite) ──
      if (!alreadyRunToday) {
        // Marque d'abord le run (évite les exécutions concurrentes / doublons).
        await db.sweepState.upsert({
          where: { key: stateKey },
          create: { key: stateKey, lastRun: now },
          update: { lastRun: now },
        });

        const eleves = await db.eleve.findMany({
          where: { organisationId: org.id, statut: "ACTIF" },
          select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } } },
        });
        if (eleves.length > 0) {
          const jour = await jourStateForEleves(
            org.id,
            eleves.map((e) => e.id),
            today
          );
          const missing = eleves.filter((e) => {
            const j = jour.get(e.id);
            if (!j) return false;
            return !j.entreeAt && !j.declareAbsence;
          });

          const nowLabel = formatHHhMM(now);
          const directeurs = await membreUserIdsOfOrg(org.id, ["DIRECTEUR"]);
          for (const m of missing) {
            // Alerte persistée (idempotente : unique eleveId+date) puis notification.
            await db.alerteNonArrive
              .upsert({
                where: { eleveId_date: { eleveId: m.id, date: today } },
                create: { organisationId: org.id, eleveId: m.id, date: today, statut: "OUVERTE" },
                update: {}, // déjà ouverte (ou déjà traitée) : aucune régression de statut
              })
              .catch(() => undefined);
            // Règle 16 — message normalisé « ⚠️ [Prénom Nom], classe [Classe], … »
            const msgTuteur = `⚠️ ${m.firstName} ${m.lastName}, classe ${m.classe.name}, n'est pas encore arrivé(e) à l'école à ${nowLabel}.`;
            if (directeurs.length > 0) {
              await notifyUsers({
                userIds: directeurs,
                title: `${m.firstName} n'est pas encore arrivé(e) — ${m.classe.name}`,
                body: `${org.name} — à ${nowLabel}, aucune entrée scannée aujourd'hui pour ${m.firstName} ${m.lastName} (${m.classe.name}) et aucune absence déclarée. L'alerte est visible dans votre tableau de bord ; les parents peuvent la confirmer en un clic depuis leur espace.`,
                type: "CHILD_HOME",
                push: true,
              });
            }
            const tuteursCompte = await db.tuteur.findMany({
              where: { eleveId: m.id, userId: { not: null } },
              select: { userId: true },
            });
            if (tuteursCompte.length > 0) {
              await notifyUsers({
                userIds: tuteursCompte.map((t) => t.userId as string),
                title: msgTuteur,
                body: `${org.name} — confirmez la situation en un clic depuis votre espace parent : « Enfant malade », « En route / Retard » ou « Urgence : l'enfant a quitté la maison ».`,
                type: "CHILD_HOME",
                push: true,
              });
            }
            // Canal WhatsApp (règle 16 : push + WhatsApp) — tous les tuteurs,
            // même ceux qui n'ont pas encore de compte PWA.
            await notifyTuteursWhatsApp(m.id, msgTuteur);
          }
        }
      }

      // ── Passe de fermeture (à chaque sweep, coût minime) : une alerte
      // ouverte se lève quand l'élève est scanné à l'entrée ou quand une
      // déclaration d'absence parent est enregistrée après le déclenchement. ──
      const ouvertes = await db.alerteNonArrive.findMany({
        where: { organisationId: org.id, date: today, statut: "OUVERTE" },
        select: { id: true, eleveId: true },
      });
      if (ouvertes.length > 0) {
        const jour = await jourStateForEleves(org.id, ouvertes.map((a) => a.eleveId), today);
        for (const a of ouvertes) {
          const j = jour.get(a.eleveId);
          if (!j) continue;
          if (j.entreeAt) {
            await db.alerteNonArrive.update({
              where: { id: a.id },
              data: { statut: "ARRIVEE", resolvedAt: j.entreeAt },
            });
          } else if (j.declareAbsence) {
            await db.alerteNonArrive.update({
              where: { id: a.id },
              data: { statut: "JUSTIFIEE", resolvedAt: new Date() },
            });
          }
        }
      }
    }
  } catch (e) {
    // Best-effort : le sweep école ne doit jamais faire tomber le sweep principal.
    console.error("[sweep] Alerte école échouée:", e);
  }
}

// ─────────────────────────────────────────────────────────────
// LIAISON PARENT ↔ COMPTE (appelée à la connexion).
// Les tuteurs sont créés par le directeur AVANT que le parent n'ait un compte.
// À la première connexion du parent, on rattache donc les fiches tuteur
// dont le téléphone correspond, puis on crée l'adhésion PARENT dans les écoles
// concernées : le parent voit l'école dans « Mes organisations » et le journal
// de ses enfants dans la PWA.
// ─────────────────────────────────────────────────────────────
export async function syncParentAccess(userId: string): Promise<void> {
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { phone: true } });
    if (!user) return;

    // 1) Rattache les fiches tuteur sans compte dont le téléphone correspond.
    await db.tuteur.updateMany({
      where: { phone: user.phone, userId: null },
      data: { userId },
    });

    // 2) Garantit l'appartenance PARENT dans chaque école où l'utilisateur a
    // une fiche tuteur — même si la fiche était déjà liée (ex : compte créé par
    // le directeur depuis le dashboard, ou compte déjà membre staff de
    // l'école : un directeur-parent garde son rôle, l'appartenance manquante
    // est créée en PARENT sans jamais écraser un rôle existant).
    const liens = await db.tuteur.findMany({
      where: { userId },
      select: { eleve: { select: { organisationId: true } } },
    });
    const orgIds = [...new Set(liens.map((l) => l.eleve.organisationId))];
    for (const orgId of orgIds) {
      await db.membreOrganisation
        .upsert({
          where: { organisationId_userId: { organisationId: orgId, userId } },
          create: { organisationId: orgId, userId, role: "PARENT" },
          update: {}, // déjà membre (staff ou parent, actif ou suspendu) : rien à changer
        })
        .catch(() => undefined);
    }
  } catch (e) {
    // Best-effort : la connexion ne doit jamais échouer à cause de la liaison.
    console.error("[auth] Liaison parent échouée:", e);
  }
}
