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
import { membreUserIdsOfOrg, parseOrgConfig } from "@/core/org";

export const DAKAR_TZ = "Africa/Dakar";

/** Alphabet sans caractères ambigus (même convention que le core organisations). */
export const ALPHANUM = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const AUDIO_MAX_BYTES = 3 * 1024 * 1024; // 3 Mo
export const AUDIO_MAX_SEC = 180; // 3 minutes

export type SortieMode = "TUTEUR_REQUIS" | "AUTONOME";

export type ClasseDetails = { niveau?: string | null; sortieMode?: SortieMode };

// ─────────────────────────────────────────────────────────────
// Heure / date Dakar (UTC+0 — on garde Intl pour la conformité affichage)
// ─────────────────────────────────────────────────────────────

export function dakarHourMinute(d: Date): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: DAKAR_TZ,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return { hour: Number.isFinite(hour) ? hour : 0, minute: Number.isFinite(minute) ? minute : 0 };
}

/** Date du jour en heure Dakar : YYYY-MM-DD. */
export function dakarDateStr(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DAKAR_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Heure lisible « 8h03 » en heure Dakar. */
export function formatHHhMM(d: Date): string {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: DAKAR_TZ,
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const h = parts.find((p) => p.type === "hour")?.value ?? "0";
  const m = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${Number(h)}h${m}`;
}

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

export function dayBounds(date: string): { start: Date; end: Date } {
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start, end };
}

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
  mode: "ECOLE" | "SECOURS";
  org: { name: string; logo: string | null; neighborhood: string | null; themePrimary: string };
  eleve: { firstName: string; classeName: string; anneeLabel: string | null };
  jour: { entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean };
  jourLabel: string;
  tuteurs: { name: string; phone: string; relation: string }[];
};

function jourLabelFor(j: PublicJour, duringClass: boolean): string {
  const entreePending = j.entreeAt && (!j.sortieAt || j.sortieAt < j.entreeAt);
  if (duringClass) {
    if (entreePending && j.entreeAt) return `entré à ${formatHHhMM(new Date(j.entreeAt))}`;
    if (j.declareAbsence) return "absence déclarée aujourd'hui";
    if (j.entreeAt && j.sortieAt) return `entré à ${formatHHhMM(new Date(j.entreeAt))}, sorti à ${formatHHhMM(new Date(j.sortieAt))}`;
    return "pas encore arrivé";
  }
  if (entreePending && j.entreeAt) return `encore à l'école, entré à ${formatHHhMM(new Date(j.entreeAt))}`;
  if (j.sortieAt && j.entreeAt && j.sortieAt >= j.entreeAt) return `sorti de l'école à ${formatHHhMM(new Date(j.sortieAt))}`;
  if (j.declareAbsence) return "absence déclarée aujourd'hui";
  return "aucun passage enregistré aujourd'hui";
}

/** Données publiques d'une carte élève (mode caméléon selon les horaires de classe). */
export async function getPublicEleveData(code: string): Promise<PublicEleveData | null> {
  const clean = code.trim().toUpperCase();
  if (!/^ELV-[A-Z0-9]{4,10}$/.test(clean)) return null;
  const eleve = await db.eleve.findUnique({
    where: { carteCode: clean },
    include: {
      classe: { select: { name: true } },
      annee: { select: { label: true } },
      organisation: true,
      tuteurs: true,
    },
  });
  if (!eleve) return null;

  const cfg = parseOrgConfig(eleve.organisation.config);
  const { hour, minute } = dakarHourMinute(new Date());
  const nowMin = hour * 60 + minute;
  const debut = (cfg.horaires?.debutClasseHour ?? 8) * 60;
  const fin = (cfg.horaires?.finClasseHour ?? 17) * 60;
  const duringClass = nowMin >= debut && nowMin < fin;

  const today = dakarDateStr(new Date());
  const jour = await jourStateForEleves(eleve.organisationId, [eleve.id], today);
  const state = jour.get(eleve.id) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motifAbsence: null };
  const publicJour: PublicJour = {
    entreeAt: state.entreeAt ? state.entreeAt.toISOString() : null,
    sortieAt: state.sortieAt ? state.sortieAt.toISOString() : null,
    declareAbsence: state.declareAbsence,
  };

  const tuteurs = duringClass
    ? []
    : eleve.tuteurs
        .filter((t) => t.peutRecuperer)
        .map((t) => ({ name: t.name, phone: t.phone, relation: relationLabel(t.relation) }));

  return {
    mode: duringClass ? "ECOLE" : "SECOURS",
    org: {
      name: eleve.organisation.name,
      logo: eleve.organisation.logo,
      neighborhood: eleve.organisation.neighborhood,
      themePrimary: cfg.theme?.primary ?? "#065f46",
    },
    eleve: {
      firstName: eleve.firstName,
      classeName: eleve.classe.name,
      anneeLabel: eleve.annee?.label ?? null,
    },
    jour: publicJour,
    jourLabel: jourLabelFor(publicJour, duringClass),
    tuteurs,
  };
}

// ─────────────────────────────────────────────────────────────
// Sweep école — alerte « élève non arrivé » à l'heure configurée
// Clé SweepState : school-nonarrive-<orgId>, vérifiée minute par minute.
// ─────────────────────────────────────────────────────────────

export async function sweepSchoolAlerts(now: Date = new Date()): Promise<void> {
  try {
    const orgs = await db.organisation.findMany({ where: { type: "SCHOOL", status: "ACTIVE" }, select: { id: true, name: true, config: true } });
    for (const org of orgs) {
      const cfg = parseOrgConfig(org.config);
      const alertHour = cfg.alertes?.nonArriveHour ?? 8;
      const alertMinute = cfg.alertes?.nonArriveMinute ?? 30;
      const alertMin = alertHour * 60 + alertMinute;
      const { hour, minute } = dakarHourMinute(now);
      if (hour * 60 + minute < alertMin) continue;

      const today = dakarDateStr(now);
      const stateKey = `school-nonarrive-${org.id}`;
      const state = await db.sweepState.findUnique({ where: { key: stateKey } });
      if (state && dakarDateStr(state.lastRun) === today) continue;
      // Marque d'abord le run (évite les exécutions concurrentes / doublons).
      await db.sweepState.upsert({
        where: { key: stateKey },
        create: { key: stateKey, lastRun: now },
        update: { lastRun: now },
      });

      const eleves = await db.eleve.findMany({
        where: { organisationId: org.id, statut: "ACTIF" },
        select: { id: true, firstName: true, lastName: true },
      });
      if (eleves.length === 0) continue;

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
      if (missing.length === 0) continue;

      const directeurIds = await membreUserIdsOfOrg(org.id, ["DIRECTEUR"]);
      // Tuteurs avec compte PWA (notif in-app + push)
      const tuteurs = await db.tuteur.findMany({
        where: { eleveId: { in: missing.map((m) => m.id) }, userId: { not: null } },
        select: { userId: true, eleveId: true },
      });
      const accountIdsByEleve = new Map<string, string[]>();
      for (const t of tuteurs) {
        if (!t.userId) continue;
        const list = accountIdsByEleve.get(t.eleveId) ?? [];
        list.push(t.userId);
        accountIdsByEleve.set(t.eleveId, list);
      }

      const nowLabel = formatHHhMM(now);
      for (const m of missing) {
        const parentIds = accountIdsByEleve.get(m.id) ?? [];
        await notifyUsers({
          userIds: [...parentIds, ...directeurIds],
          title: `${m.firstName} n'est pas encore arrivé à l'école`,
          body: `${org.name} — à ${nowLabel}, aucune entrée scannée aujourd'hui pour ${m.firstName} ${m.lastName} et aucune absence déclarée. Contactez l'école si nécessaire.`,
          type: "CHILD_HOME",
          push: true,
        });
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
// À la première connexion du parent (OTP), on rattache donc les fiches tuteur
// dont le téléphone correspond, puis on crée l'adhésion PARENT dans les écoles
// concernées : le parent voit l'école dans « Mes organisations » et le journal
// de ses enfants dans la PWA.
// ─────────────────────────────────────────────────────────────
export async function syncParentAccess(userId: string): Promise<void> {
  try {
    const user = await db.user.findUnique({ where: { id: userId }, select: { phone: true } });
    if (!user) return;

    const linked = await db.tuteur.updateMany({
      where: { phone: user.phone, userId: null },
      data: { userId },
    });
    if (linked.count === 0) return;

    const liens = await db.tuteur.findMany({
      where: { userId },
      select: { eleve: { select: { organisationId: true } } },
    });
    const orgIds = [...new Set(liens.map((l) => l.eleve.organisationId))];
    for (const orgId of orgIds) {
      const exists = await db.membreOrganisation.findUnique({
        where: { organisationId_userId: { organisationId: orgId, userId } },
        select: { id: true },
      });
      if (!exists) {
        await db.membreOrganisation
          .create({ data: { organisationId: orgId, userId, role: "PARENT" } })
          .catch(() => undefined);
      }
    }
  } catch (e) {
    // Best-effort : la connexion ne doit jamais échouer à cause de la liaison.
    console.error("[auth] Liaison parent échouée:", e);
  }
}
