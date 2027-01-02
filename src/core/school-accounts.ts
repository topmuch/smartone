// ─────────────────────────────────────────────────────────────
// CORE — Comptes école : identifiants générés, journal des actions sensibles,
// purge définitive de la corbeille.
// Règles produit (décisions validées) :
//   - TOUS les identifiants générés par la plateforme utilisent le domaine
//     UNIQUE @smart-one.pro, construit à partir du nom de l'établissement ou
//     de la personne, sans séparateur (École Dieuppeul → ecoledieuppeul) ;
//   - si l'adresse existe déjà → numéro incrémenté (ecoledieuppeul2@…) ;
//   - mot de passe temporaire : 10 caractères lettres + chiffres, facile à
//     dicter (syllabes prononçables + chiffres), affiché UNE seule fois ;
//   - toute action sensible est journalisée (ActionLog) : qui, quand, quoi.
// ─────────────────────────────────────────────────────────────
import { unlink } from "fs/promises";
import path from "path";
import { db } from "@/lib/db";
import { audioDir } from "@/core/school";

/** Domaine UNIQUE des identifiants générés par la plateforme (règle globale). */
export const SCHOOL_DOMAIN = "smart-one.pro";

/** Nombre de jours en corbeille avant purge définitive. */
export const CORBEILLE_JOURS = 30;

/** Domaines historiques : les identifiants générés avant la règle unique
 *  restent reconnaissables comme « identifiants de la plateforme » (utile
 *  pour régénérer / supprimer ces comptes sans jamais toucher aux emails
 *  personnels). */
export const LEGACY_IDENTIFIER_DOMAINS = ["smartone.pro", "plateforme.sn"];

/** Un identifiant a-t-il été généré par la plateforme (vs email personnel) ? */
export function isPlatformIdentifier(email: string | null | undefined): boolean {
  if (!email) return false;
  const lower = email.toLowerCase();
  return (
    lower.endsWith(`@${SCHOOL_DOMAIN}`) ||
    LEGACY_IDENTIFIER_DOMAINS.some((d) => lower.endsWith(`@${d}`))
  );
}

/** Caractères sans ambigüité (jamais de 0/O, 1/l/I) pour les mots de passe. */
const CONSONNES = "bcdfgkmnprstvz";
const VOYELLES = "aeiou";
const CHIFFRES = "23456789";

/** Concaténation alphanumérique : accents retirés, minuscules, SANS séparateur.
 *  « École Dieuppeul » → « ecoledieuppeul », « Amina Boutique » → « aminaboutique ». */
export function concatSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 40) || "membre"
  );
}

/** Slug « nom-ecole » : accents retirés, minuscules, tirets (affichage). */
export function orgSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/-{2,}/g, "-")
      .slice(0, 40) || "ecole"
  );
}

/** Slug « prenomnom » à partir d'un nom complet (règle : nomduparent@…). */
function personSlug(name: string): string {
  return concatSlug(name).slice(0, 30);
}

/**
 * Mot de passe temporaire : 10 caractères — 6 lettres en syllabes prononçables
 * (consonne+voyelle) + 4 chiffres, sans caractères ambigus. Ex : « vosima7423 ».
 */
export function generateTempPassword(): string {
  const lettre = (pool: string) => pool[Math.floor(Math.random() * pool.length)] ?? "a";
  let lettres = "";
  for (let i = 0; i < 3; i++) {
    lettres += lettre(CONSONNES) + lettre(VOYELLES);
  }
  let chiffres = "";
  for (let i = 0; i < 4; i++) {
    chiffres += lettre(CHIFFRES);
  }
  return lettres + chiffres;
}

/** Email unique sur @smart-one.pro : suffixe numérique incrémenté si pris. */
export async function uniqueEmail(localBase: string): Promise<string> {
  const base = localBase.toLowerCase();
  for (let i = 0; i < 30; i++) {
    const local = i === 0 ? base : `${base}${i + 1}`;
    const email = `${local}@${SCHOOL_DOMAIN}`;
    const taken = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (!taken) return email;
  }
  return `${base}${Date.now().toString(36).slice(-4)}@${SCHOOL_DOMAIN}`;
}

/** Identifiant du directeur : le nom de l'école. « École Dieuppeul » → ecoledieuppeul@smart-one.pro */
export async function emailDirecteur(orgName: string): Promise<string> {
  const slug = concatSlug(orgName);
  const local = slug.startsWith("ecole") ? slug : `ecole${slug}`;
  return uniqueEmail(local);
}

/** Identifiant d'un enseignant / gardien : le nom de la personne (règle « employés »). */
export async function emailPersonneEcole(personName: string): Promise<string> {
  return uniqueEmail(personSlug(personName));
}

/** Alias historiques conservés (même logique : nom de la personne). */
export const emailEnseignant = emailPersonneEcole;
export const emailGardien = emailPersonneEcole;

/** Journal d'une action sensible (ActionLog) — best-effort, jamais bloquant. */
export async function logAction(input: {
  actorId?: string | null;
  actorName: string;
  action: string;
  targetUser?: string | null;
  orgId?: string | null;
  orgName?: string | null;
  detail?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.actionLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorName: input.actorName,
        action: input.action,
        targetUser: input.targetUser ?? null,
        orgId: input.orgId ?? null,
        orgName: input.orgName ?? null,
        detail: JSON.stringify(input.detail ?? {}),
      },
    });
  } catch (e) {
    console.error("[school-accounts] ActionLog échoué:", e);
  }
}

/** Message de partage des identifiants école (WhatsApp / email, sans Twilio). */
export function messageIdentifiants(opts: {
  name: string;
  login: string;
  password: string;
  space: string;
}): string {
  return [
    `Bonjour ${opts.name}, voici vos identifiants SmartOne (${opts.space}) :`,
    ``,
    `Identifiant de connexion : ${opts.login}`,
    `Mot de passe temporaire : ${opts.password}`,
    ``,
    `Connexion : https://smart-one.pro/login/ecole`,
    `Ce mot de passe temporaire est à changer dès votre première connexion.`,
    `Il ne sera plus affiché ensuite : conservez-le ou changez-le immédiatement.`,
  ].join("\n");
}

// ─────────────────────────────────────────────────────────────
// CORBEILLE — SUPPRESSION DÉFINITIVE (règle superadmin).
// « Suppression définitive » = TOUT est supprimé immédiatement, sans
// possibilité de récupération : élèves, classes, tuteurs, personnes
// autorisées, absences, alertes, cantine/bus, JOURNAL DES SCANS (preuves
// comprises), documents audio (messages vocaux + réponses), invitations,
// factures et abonnements, logs d'administration — puis les comptes créés
// uniquement pour cette école sont supprimés définitivement.
// Utilisée par l'action « purge » du superadmin ET par la purge automatique
// des 30 jours (même règle, même résultat).
// ─────────────────────────────────────────────────────────────
export type PurgeEcoleResult = {
  eleves: number;
  classes: number;
  scans: number;
  documents: number;
  comptesPurges: string[];
  comptesConserves: string[];
};

export async function purgeEcoleDefinitive(orgId: string): Promise<PurgeEcoleResult> {
  const eleves = await db.eleve.findMany({ where: { organisationId: orgId }, select: { id: true } });
  const eleveIds = eleves.map((e) => e.id);
  const classes = await db.unite.count({ where: { organisationId: orgId } });
  const scans = await db.scans.count({ where: { organisationId: orgId } });

  // Comptes membres AVANT suppression (nettoyage ensuite).
  const membres = await db.membreOrganisation.findMany({
    where: { organisationId: orgId },
    select: { userId: true },
  });
  const memberUserIds = [...new Set(membres.map((m) => m.userId).filter((v): v is string => Boolean(v)))];

  // Documents audio sur disque (messages vocaux + réponses) — collectés avant suppression.
  const messages = await db.messagesVocaux.findMany({
    where: { organisationId: orgId },
    select: { fileUrl: true, reponses: { select: { fileUrl: true } } },
  });
  const audioFiles: string[] = [];
  for (const m of messages) {
    if (m.fileUrl) audioFiles.push(m.fileUrl);
    for (const r of m.reponses) if (r.fileUrl) audioFiles.push(r.fileUrl);
  }

  // ── Transaction : tout ou rien, y compris le journal des scans. ──
  await db.$transaction([
    // Données liées aux élèves
    db.tuteur.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.personneAutorisee.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.affectationBus.deleteMany({ where: { eleveId: { in: eleveIds } } }),
    db.eleve.deleteMany({ where: { organisationId: orgId } }),
    db.alerteNonArrive.deleteMany({ where: { organisationId: orgId } }),
    // Documents : messages vocaux (fichiers supprimés du disque ensuite) + réponses
    db.reponsesVocales.deleteMany({ where: { message: { organisationId: orgId } } }),
    db.messagesVocaux.deleteMany({ where: { organisationId: orgId } }),
    // Calendrier, invitations, facturation, abonnements
    db.jourFermeture.deleteMany({ where: { organisationId: orgId } }),
    db.invites.deleteMany({ where: { organisationId: orgId } }),
    db.factureOrg.deleteMany({ where: { organisationId: orgId } }),
    db.abonnementOrg.deleteMany({ where: { organisationId: orgId } }),
    // Sorties scolaires : participants puis sorties (même règle « tout supprimer »)
    db.sortieParticipant.deleteMany({ where: { sortie: { organisationId: orgId } } }),
    db.sortieScolaire.deleteMany({ where: { organisationId: orgId } }),
    // JOURNAL DES SCANS — preuves comprises (règle « tout supprimer »)
    db.scans.deleteMany({ where: { organisationId: orgId } }),
    // Journal d'administration et de connexion de l'école
    db.actionLog.deleteMany({ where: { orgId } }),
    db.loginLog.deleteMany({ where: { orgId } }),
    // Structure
    db.anneeScolaire.deleteMany({ where: { organisationId: orgId } }),
    db.bus.deleteMany({ where: { organisationId: orgId } }),
    db.unite.deleteMany({ where: { organisationId: orgId } }),
    db.membreOrganisation.deleteMany({ where: { organisationId: orgId } }),
    db.organisation.delete({ where: { id: orgId } }),
  ]);

  // ── Fichiers audio du disque (best-effort, jamais bloquant). ──
  const dir = audioDir();
  for (const url of audioFiles) {
    const filename = url.split("/").pop() ?? "";
    if (!/^[A-Za-z0-9._-]+$/.test(filename) || filename.includes("..")) continue;
    await unlink(path.join(dir, filename)).catch(() => undefined);
  }

  // ── Comptes créés uniquement pour cette école : supprimés définitivement. ──
  const comptesPurges: string[] = [];
  const comptesConserves: string[] = [];
  for (const userId of memberUserIds) {
    const [tuteurs, logements, autresOrgs] = await Promise.all([
      db.tuteur.count({ where: { userId } }),
      db.logementMember.count({ where: { userId } }),
      db.membreOrganisation.count({ where: { userId } }),
    ]);
    if (tuteurs > 0 || logements > 0 || autresOrgs > 0) {
      comptesConserves.push(userId);
      continue;
    }
    const compte = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, residenceId: true, blocked: true },
    });
    if (!compte || compte.role === "SUPERADMIN" || compte.role === "MANAGER" || compte.role === "GUARD" || compte.residenceId) {
      comptesConserves.push(userId);
      continue;
    }
    try {
      await db.$transaction([
        db.session.deleteMany({ where: { userId } }),
        db.pushSubscription.deleteMany({ where: { userId } }),
        db.notification.deleteMany({ where: { userId } }),
        db.user.delete({ where: { id: userId } }),
      ]);
      comptesPurges.push(userId);
    } catch {
      // D'autres tables référencent ce compte (scans cité, commandes…) :
      // conservation bloquée — aucune donnée de l'école ne reste accessible.
      await db.user.update({ where: { id: userId }, data: { blocked: true } }).catch(() => undefined);
      comptesConserves.push(userId);
    }
  }

  return { eleves: eleveIds.length, classes, scans, documents: audioFiles.length, comptesPurges, comptesConserves };
}
