// ─────────────────────────────────────────────────────────────
// SORTIES SCOLAIRES — logique métier partagée.
//  - Statut EFFECTIF calculé (jamais stocké) : « Départ à confirmer »
//    apparaît dès l'heure de départ prévue, la sortie se termine
//    automatiquement à l'heure de retour prévue (+ prolongations) même
//    si le retour n'est pas confirmé — la fiche QR publique et la
//    liste restent ainsi exactes à la seconde, sans écriture différée.
//  - Notifications aux parents : in-app (comptes PWA) + WhatsApp/SMS
//    au numéro de chaque parent — les deux canaux, jamais de faux envoi.
//  - Rappel « confirmez le départ » 15 minutes après l'heure prévue,
//    adressé à l'enseignant dans son espace (sweep).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { notifyUsers } from "@/lib/notify";
import { notifyTuteursWhatsApp, formatHHhMM } from "@/core/school";
import { dakarDateStr, dakarHourMinute, minutesToHHMM } from "@/core/time-dakar";

/** Statut stocké en base. */
export type SortieStatut = "PLANIFIEE" | "EN_COURS" | "TERMINEE" | "ANNULEE";

/** Statut EFFECTIF calculé — ce que voient la liste et la fiche QR. */
export type SortieStatutEffectif =
  | "A_VENIR"
  | "A_CONFIRMER" // heure de départ atteinte, départ pas encore confirmé
  | "EN_COURS" // départ confirmé, retour pas encore confirmé, fin pas atteinte
  | "TERMINEE" // retour confirmé
  | "TERMINEE_SANS_RETOUR" // fin atteinte sans confirmation du retour
  | "ANNULEE"
  | "PASSEE"; // prévue mais jamais partie (date passée)

type SortieBase = {
  statut: string;
  date: string;
  departMin: number;
  retourPrevuMin: number;
  prolongationMin: number;
  departReelAt: Date | null;
  retourReelAt: Date | null;
};

/** Heure de retour prévue EFFECTIVE : prévue + prolongations cumulées. */
export function finEffectiveMin(s: SortieBase): number {
  return s.retourPrevuMin + s.prolongationMin;
}

/** Heure de Dakar actuelle en minutes depuis minuit. */
export function maintenantMin(now: Date = new Date()): number {
  const { hour, minute } = dakarHourMinute(now);
  return hour * 60 + minute;
}

/** Statut effectif d'une sortie — la source de vérité de l'affichage. */
export function statutEffectifSortie(s: SortieBase, now: Date = new Date()): SortieStatutEffectif {
  if (s.statut === "ANNULEE") return "ANNULEE";
  if (s.statut === "TERMINEE") return "TERMINEE";
  const today = dakarDateStr(now);
  const nowMin = maintenantMin(now);
  const fin = finEffectiveMin(s);
  if (s.statut === "EN_COURS") {
    // Retour confirmé → terminée. Sinon : en cours jusqu'à l'heure de
    // retour prévue (+ prolongations) — puis terminée sans confirmation.
    if (s.retourReelAt) return "TERMINEE";
    if (s.date === today && nowMin <= fin) return "EN_COURS";
    return "TERMINEE_SANS_RETOUR";
  }
  // PLANIFIEE : départ pas confirmé.
  if (s.date === today) {
    if (nowMin < s.departMin) return "A_VENIR";
    if (nowMin <= fin) return "A_CONFIRMER";
    return "PASSEE";
  }
  return s.date > today ? "A_VENIR" : "PASSEE";
}

/** Sortie active pour la fiche QR publique d'un élève : bascule
 *  « enseignant en contact principal ». Active uniquement quand le
 *  départ est CONFIRMÉ et que le retour n'est ni confirmé ni atteint. */
export async function sortieActivePourEleve(
  organisationId: string,
  eleveId: string,
  now: Date = new Date()
): Promise<{
  id: string;
  lieu: string;
  retourPrevuLabel: string;
  enseignantNom: string;
  enseignantPhone: string;
  enseignantWhatsapp: string;
} | null> {
  const sortie = await db.sortieScolaire.findFirst({
    where: {
      organisationId,
      statut: "EN_COURS",
      retourReelAt: null,
      departReelAt: { not: null },
      participants: { some: { eleveId } },
    },
    orderBy: { createdAt: "desc" },
  });
  if (!sortie) return null;
  if (statutEffectifSortie(sortie, now) !== "EN_COURS") return null;
  return {
    id: sortie.id,
    lieu: sortie.lieu,
    retourPrevuLabel: minutesToHHMM(finEffectiveMin(sortie)),
    enseignantNom: sortie.enseignantNom,
    enseignantPhone: sortie.enseignantPhone,
    enseignantWhatsapp: sortie.enseignantWhatsapp || sortie.enseignantPhone,
  };
}

/** Message « est parti(e) » accordé au sexe de l'élève. */
function accordParti(sexe: string): string {
  return sexe === "F" ? "partie" : "parti";
}
function accordRentre(sexe: string): string {
  return sexe === "F" ? "rentrée" : "rentré";
}

/**
 * Notifie les parents des élèves participants — les DEUX canaux :
 * notification dans l'espace parent (comptes PWA, + push) et message
 * WhatsApp au numéro de chaque parent (SMS de repli si WhatsApp non
 * configuré). Aucune notification pour les élèves non participants.
 * `message(p)` reçoit le participant (prénom, sexe) — le message est
 * personnalisé par enfant.
 */
export async function notifierParentsSortie(
  sortieId: string,
  titre: (p: { prenom: string; sexe: string }) => string,
  message: (p: { prenom: string; sexe: string }) => string
): Promise<void> {
  const participants = await db.sortieParticipant.findMany({ where: { sortieId } });
  for (const p of participants) {
    const prenom = p.elevePrenom;
    const sexe = p.eleveSexe;
    // 1. Espace parent : comptes PWA des tuteurs (in-app + push).
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId: p.eleveId },
      select: { userId: true },
    });
    const userIds = tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v));
    if (userIds.length > 0) {
      await notifyUsers({
        userIds,
        title: titre({ prenom, sexe }),
        body: message({ prenom, sexe }),
        type: "CHILD_HOME",
        push: true,
      }).catch(() => undefined);
    }
    // 2. WhatsApp au numéro de chaque parent (SMS de repli) — best-effort.
    await notifyTuteursWhatsApp(p.eleveId, message({ prenom, sexe })).catch(() => undefined);
  }
}

/** Messages types (départ / prolongation / retour). */
export function messageDepart(p: { prenom: string; sexe: string }, s: { lieu: string; enseignantNom: string }, retourLabel: string): string {
  return `${p.prenom} est ${accordParti(p.sexe)} en sortie scolaire à ${s.lieu} avec ${s.enseignantNom}. Retour prévu à ${retourLabel}.`;
}
export function messageProlongation(p: { prenom: string; sexe: string }, s: { lieu: string }, retourLabel: string): string {
  return `La sortie scolaire de ${p.prenom} à ${s.lieu} est prolongée, retour prévu à ${retourLabel}.`;
}
export function messageRetour(p: { prenom: string; sexe: string }, s: { lieu: string }): string {
  return `${p.prenom} est ${accordRentre(p.sexe)} de la sortie scolaire à ${s.lieu}.`;
}

/** Classes rattachées à un enseignant (meta du membre : classeId, ou
 *  classeIds pour un multi-classes futur). */
export function classesDeEnseignant(meta: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(meta || "{}") as { classeId?: string; classeIds?: string[] };
    return [...new Set([parsed.classeId, ...(parsed.classeIds ?? [])].filter((v): v is string => Boolean(v)))];
  } catch {
    return [];
  }
}

/**
 * Sweep « sorties scolaires » — rappel de confirmation du départ :
 * 15 minutes après l'heure de départ prévue, si le départ n'est pas
 * confirmé, l'enseignant reçoit un rappel dans son espace (notification
 * in-app + push). Une seule fois par sortie (rappelDepartAt). Aucune
 * notification aux parents sans confirmation — jamais.
 */
export async function sweepSortiesRappel(now: Date = new Date()): Promise<void> {
  const today = dakarDateStr(now);
  const nowMin = maintenantMin(now);
  const aConfirmer = await db.sortieScolaire.findMany({
    where: {
      statut: "PLANIFIEE",
      departReelAt: null,
      rappelDepartAt: null,
      date: today,
      departMin: { lte: nowMin - 15 },
      retourPrevuMin: { gte: nowMin }, // inutile de rappeler une sortie déjà finie
    },
    select: { id: true, lieu: true, enseignantUserId: true, enseignantNom: true, departMin: true },
  });
  for (const s of aConfirmer) {
    // Marque d'abord (idempotence) puis notifie l'enseignant.
    await db.sortieScolaire.update({ where: { id: s.id }, data: { rappelDepartAt: now } });
    if (s.enseignantUserId) {
      await notifyUsers({
        userIds: [s.enseignantUserId],
        title: `Sortie à confirmer — ${s.lieu}`,
        body: `Le départ était prévu à ${minutesToHHMM(s.departMin)} : confirmez-le (« Départ effectué ») quand le groupe est parti, ou annulez la sortie.`,
        type: "INFO",
        push: true,
      }).catch(() => undefined);
    }
  }
}

/** Horodatage lisible (heure de Dakar) pour l'historique. */
export function heureLabel(at: Date | null): string {
  return at ? formatHHhMM(at) : "—";
}
