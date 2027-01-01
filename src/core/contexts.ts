// ─────────────────────────────────────────────────────────────
// CORE — Contextes produits d'un utilisateur (routage post-connexion).
// Plateforme multi-produits, contextes étanches :
//   Smart Cité    : rôle global cité (RESIDENT avec logement, GUARD, MANAGER)
//   Smart School  : appartenance MembreOrganisation (type SCHOOL)
//   Smart Business: appartenance MembreOrganisation (type BUSINESS)
// Un compte peut cumuler plusieurs contextes (ex : directrice d'école ET
// syndique de sa résidence) → il choisit son espace sur /organisations.
// Le rôle global User.role reste cité uniquement : il ne donne JAMAIS
// accès aux espaces école / commerce.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { ROLE_LABELS } from "@/core/org";

export type ProductContext = {
  type: "CITE" | "SCHOOL" | "BUSINESS";
  href: string;
  label: string;
  detail: string;
  orgId: string | null;
};

export type ContextUser = {
  id: string;
  role: string;
  residenceId: string | null;
};

/** Tous les espaces accessibles d'un utilisateur (cité + écoles + commerces). */
export async function resolveUserContexts(user: ContextUser): Promise<ProductContext[]> {
  if (user.role === "SUPERADMIN") {
    return [
      {
        type: "CITE",
        href: "/superadmin",
        label: "Back-office SmartOne",
        detail: "Administration de la plateforme",
        orgId: null,
      },
    ];
  }

  const contexts: ProductContext[] = [];

  // ── Smart Cité (rôle cité) ──
  if (user.role === "MANAGER" && user.residenceId) {
    const residence = await db.residence.findUnique({
      where: { id: user.residenceId },
      select: { name: true },
    });
    contexts.push({
      type: "CITE",
      href: "/manager",
      label: "Smart Cité — Syndic",
      detail: residence ? residence.name : "Gestion de résidence",
      orgId: user.residenceId,
    });
  } else if (user.role === "GUARD" && user.residenceId) {
    const residence = await db.residence.findUnique({
      where: { id: user.residenceId },
      select: { name: true },
    });
    contexts.push({
      type: "CITE",
      href: "/guard",
      label: "Smart Cité — Gardien",
      detail: residence ? residence.name : "Guérite",
      orgId: user.residenceId,
    });
  } else if (user.role === "RESIDENT" || user.role === "MEMBRE") {
    // MEMBRE = compte créé hors cité (école, commerce) ayant rejoint une
    // résidence : il obtient le contexte Smart Cité comme un résident.
    const housings = await db.logementMember.count({ where: { userId: user.id } });
    if (housings > 0) {
      contexts.push({
        type: "CITE",
        href: "/app",
        label: "Smart Cité",
        detail: "Ma maison, QR guérite, factures",
        orgId: null,
      });
    }
  }

  // ── Smart School / Smart Business (appartenances actives) ──
  const membres = await db.membreOrganisation.findMany({
    where: {
      userId: user.id,
      status: "ACTIVE",
      organisation: { status: "ACTIVE", type: { in: ["SCHOOL", "BUSINESS"] } },
    },
    include: { organisation: { select: { id: true, name: true, type: true } } },
    orderBy: { createdAt: "asc" },
  });

  for (const m of membres) {
    const roleLabel = ROLE_LABELS[m.role] ?? m.role;
    if (m.organisation.type === "SCHOOL") {
      const href = m.role === "PARENT" ? "/school/parent" : m.role === "GARDIEN" ? "/school/vigile" : m.role === "ENSEIGNANT" ? "/school/enseignant" : "/school";
      contexts.push({
        type: "SCHOOL",
        href,
        label: `Smart School — ${m.organisation.name}`,
        detail: roleLabel,
        orgId: m.organisation.id,
      });
    } else if (m.organisation.type === "BUSINESS") {
      const href = m.role === "EMPLOYE" ? "/business/employe" : "/business";
      contexts.push({
        type: "BUSINESS",
        href,
        label: `Smart Business — ${m.organisation.name}`,
        detail: roleLabel,
        orgId: m.organisation.id,
      });
    }
  }

  return contexts;
}

/**
 * Destination après connexion :
 *   - 1 contexte  → son accueil directement ;
 *   - 0 contexte  → résident sans rattachement : onboarding ;
 *   - N contextes → sélecteur /organisations.
 */
export function homeFromContexts(contexts: ProductContext[], role: string): string {
  if (contexts.length === 1) return contexts[0]?.href ?? "/organisations";
  if (contexts.length === 0) return role === "RESIDENT" ? "/onboarding" : "/organisations";
  return "/organisations";
}

/** L'utilisateur a-t-il d'autres espaces que la cité (affichage du lien de changement d'espace) ? */
export async function hasOtherProductContexts(userId: string): Promise<boolean> {
  const count = await db.membreOrganisation.count({
    where: {
      userId,
      status: "ACTIVE",
      organisation: { status: "ACTIVE", type: { in: ["SCHOOL", "BUSINESS"] } },
    },
  });
  return count > 0;
}
