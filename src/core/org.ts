// ─────────────────────────────────────────────────────────────
// CORE — Organisations multi-produits (Smart Cité / Smart School / Smart Business)
// Un utilisateur (même numéro) peut être membre de plusieurs organisations,
// avec un rôle différent dans chacune. La sécurité est ici : un utilisateur
// ne voit que les organisations dont il est membre actif.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import type { NextResponse } from "next/server";

export const ORG_TYPES = {
  CITE: "CITE",
  SCHOOL: "SCHOOL",
  BUSINESS: "BUSINESS",
} as const;
export type OrgType = keyof typeof ORG_TYPES;

export const ROLE_LABELS: Record<string, string> = {
  SYNDIC: "Syndic",
  GARDIEN: "Gardien",
  RESIDENT: "Résident",
  MEMBRE: "Membre de la maison",
  PERSONNEL: "Personnel de maison",
  DIRECTEUR: "Directeur",
  ENSEIGNANT: "Enseignant",
  PARENT: "Parent",
  PATRON: "Patron",
  MANAGER: "Manager",
  EMPLOYE: "Employé",
};

/** Rôles considérés comme propriétaires de l'organisation, par produit. */
export const OWNER_ROLES: Record<OrgType, string[]> = {
  CITE: ["SYNDIC"],
  SCHOOL: ["DIRECTEUR"],
  BUSINESS: ["PATRON", "MANAGER"],
};

export type HoraireJour = {
  ouvert?: boolean; // false → journée fermée (QR bascule en mode secours toute la journée)
  ouverture?: string; // "HH:MM"
  fermeture?: string; // "HH:MM"
};

export type OrgConfig = {
  theme?: { primary?: string; accent?: string; name?: string };
  /** Contact public affiché sur la carte QR (téléphone de l'école / boutique). */
  contact?: { phone?: string; email?: string; urgencePhone?: string };
  horaires?: {
    ouvertureHour?: number; // boutique : heure d'ouverture attendue
    debutClasseHour?: number; // école : début des cours (legacy, remplacé par horairesEcole)
    debutClasseMinute?: number; // école : minutes du début des cours (0-59, défaut 0)
    finClasseHour?: number; // école : fin des cours
    finClasseMinute?: number; // école : minutes de la fin des cours (0-59, défaut 0)
    toleranceRetardMin?: number; // école : tolérance de retard au-delà du début des cours (défaut 15)
  };
  /** École — emplois du temps jour par jour (clé = jour ISO "1"=lundi … "7"=dimanche). */
  horairesEcole?: {
    delaiBasculeMin?: number; // minutes après la fermeture avant bascule du QR en mode secours (défaut 30)
    jours?: Record<string, HoraireJour>;
  };
  alertes?: {
    nonArriveHour?: number; // école : heure d'alerte « enfant non arrivé » (prioritaire si définie)
    nonArriveMinute?: number;
    nonArriveToleranceMin?: number; // école : délai de tolérance après le début des cours (défaut 15)
    absenceMinute?: number; // business : minutes après l'horaire de l'employé pour l'alerte absence (défaut 15)
    ouvertureMinute?: number; // business : minutes après l'ouverture pour l'alerte « boutique non ouverte » (défaut 30)
  };
  features?: string[];
};

export function parseOrgConfig(config: string | null | undefined): OrgConfig {
  try {
    const parsed = JSON.parse(config || "{}");
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
}

/** Liste des organisations (type, rôle) d'un utilisateur — écran « Mes organisations ». */
export async function organisationsDuUser(userId: string) {
  const membres = await db.membreOrganisation.findMany({
    where: { userId, status: "ACTIVE", organisation: { status: "ACTIVE" } },
    include: { organisation: true },
    orderBy: { createdAt: "asc" },
  });
  return membres.map((m) => ({
    membreId: m.id,
    role: m.role,
    roleLabel: ROLE_LABELS[m.role] ?? m.role,
    organisation: {
      id: m.organisation.id,
      name: m.organisation.name,
      type: m.organisation.type,
      logo: m.organisation.logo,
      neighborhood: m.organisation.neighborhood,
      address: m.organisation.address,
      config: parseOrgConfig(m.organisation.config),
    },
  }));
}

export async function getMembreOrganisation(orgId: string, userId: string) {
  return db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId } },
    include: { organisation: true },
  });
}

/**
 * Garde-fou API : l'utilisateur doit être membre ACTIF de l'organisation,
 * avec l'un des rôles demandés (liste vide = n'importe quel rôle).
 * Le SUPERADMIN plateforme passe toujours (gestion globale).
 */
export async function requireMembre(
  orgId: string,
  userId: string,
  roles: string[] = [],
  userRole?: string
): Promise<
  | { membre: NonNullable<Awaited<ReturnType<typeof getMembreOrganisation>>>; error: null }
  | { membre: null; error: NextResponse }
> {
  if (userRole === "SUPERADMIN") {
    const org = await db.organisation.findUnique({ where: { id: orgId } });
    if (org) {
      return {
        membre: {
          id: "superadmin",
          organisationId: orgId,
          userId,
          role: "SUPERADMIN",
          status: "ACTIVE",
          meta: "{}",
          createdAt: new Date(),
          organisation: org,
        },
        error: null,
      };
    }
  }
  const membre = await getMembreOrganisation(orgId, userId);
  if (!membre || membre.status !== "ACTIVE") {
    return { membre: null, error: jsonError("Accès refusé : organisation inconnue ou membre inactif", 403) };
  }
  // Organisation en attente de validation du superadmin (auto-inscription) :
  // tout accès produit est bloqué tant que la plateforme n'a pas validé.
  if (membre.organisation.status === "PENDING") {
    return { membre: null, error: jsonError("Cette organisation attend la validation du superadmin SmartOne", 403) };
  }
  // Organisation suspendue par la plateforme : tout accès produit est bloqué
  // (le superadmin passe toujours, il doit pouvoir inspecter).
  if (membre.organisation.status === "SUSPENDED") {
    return { membre: null, error: jsonError("Cette organisation est suspendue — accès bloqué par la plateforme", 403) };
  }
  // Facturation : une facture impayée depuis plus de 15 jours après l'échéance
  // suspend automatiquement l'accès produit (règle plateforme J+15).
  const overdue = await db.factureOrg.findFirst({
    where: { organisationId: orgId, status: "IMPAYE", dueAt: { lt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000) } },
    select: { id: true },
  });
  if (overdue) {
    return { membre: null, error: jsonError("Facturation en retard — votre accès est suspendu jusqu'à régularisation (15 jours après l'échéance)", 403) };
  }
  if (roles.length > 0 && !roles.includes(membre.role)) {
    return { membre: null, error: jsonError("Rôle insuffisant pour cette action", 403) };
  }
  return { membre, error: null };
}

/** IDs des membres actifs d'une organisation, filtrés par rôles (notification de masse). */
export async function membreUserIdsOfOrg(orgId: string, roles?: string[]): Promise<string[]> {
  const membres = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, status: "ACTIVE", ...(roles?.length ? { role: { in: roles } } : {}) },
    select: { userId: true },
  });
  return [...new Set(membres.map((m) => m.userId))];
}

/** Notification à tout ou partie des membres d'une organisation (in-app + Web Push). */
export async function notifyOrgMembers(
  orgId: string,
  opts: { title: string; body: string; type?: string; roles?: string[]; push?: boolean }
) {
  const userIds = await membreUserIdsOfOrg(orgId, opts.roles);
  await notifyUsers({ userIds, title: opts.title, body: opts.body, type: opts.type, push: opts.push });
}
