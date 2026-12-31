// ─────────────────────────────────────────────────────────────
// CATALOGUE DES MODULES SMARTONE — source de vérité unique (pur, sans DB).
// Chaque fonctionnalité de SmartOne est un module activable par organisation
// (résidence, école, boutique), piloté par le SuperAdmin.
//
// RÈGLE ABSOLUE : désactiver un module le CACHE et le BLOQUE — jamais supprimé.
// Les données d'un module désactivé sont conservées intactes : à la
// réactivation, tout réapparaît comme avant (annonces, factures, historique).
//
// ⚠️ Alertes critiques de sécurité (SOS, alerte non-arrivée, personne refusée,
// visiteurs) : elles ne peuvent PAS être désactivées — `critical: true`
// verrouille l'interrupteur et les packs sont forcés à les laisser actives.
// ─────────────────────────────────────────────────────────────

export type ProductType = "CITE" | "SCHOOL" | "BUSINESS";

export type ModuleDef = {
  key: string;
  label: string;
  description: string;
  product: ProductType;
  /** Écran principal du module (côté résident / patron). */
  href?: string;
  /** Modules exigés — l'activation est bloquée tant qu'ils ne sont pas actifs. */
  requires?: string[];
  /** Alerte critique de sécurité : toujours active, interrupteur verrouillé. */
  critical?: boolean;
  /** État par défaut d'une organisation sans ligne en base (aucune perte à l'installation). */
  defaultActive: boolean;
};

export const PRODUCT_LABELS: Record<ProductType, string> = {
  CITE: "Smart Cité",
  SCHOOL: "Smart School",
  BUSINESS: "Smart Business",
};

// ── SMART CITÉ (clé par résidence) ─────────────────────────────
export const CITE_MODULES: ModuleDef[] = [
  { key: "invitations", label: "Invitations & visiteurs", description: "QR visiteur + WhatsApp, lots d'événement, visiteurs sans QR", product: "CITE", href: "/app/invite", defaultActive: true },
  { key: "personnel", label: "Personnel de maison", description: "Cartes QR permanentes, horaires, journal du personnel", product: "CITE", href: "/app/staff", defaultActive: true },
  { key: "factures", label: "Factures & charges", description: "Charges, eau, électricité — paiements Wave/OM", product: "CITE", href: "/app/invoices", defaultActive: true },
  { key: "annonces", label: "Annonces du syndic", description: "Informations et communiqués de la résidence", product: "CITE", href: "/app/announcements", defaultActive: true },
  { key: "signalements", label: "Signalements", description: "Un problème ? Photo + suivi de statut", product: "CITE", href: "/app/reports", defaultActive: true },
  { key: "sos", label: "SOS & urgences", description: "Alerte immédiate guérite + médecin de garde + secours", product: "CITE", href: "#sos", critical: true, defaultActive: true },
  { key: "courses", label: "Liste de courses", description: "Liste partagée du logement", product: "CITE", href: "/app/shopping", defaultActive: true },
  { key: "espaces", label: "Espaces communs", description: "Piscine, tennis, salle de fête — réservations", product: "CITE", href: "/app/amenities", defaultActive: true },
  { key: "marketplace", label: "Marketplace", description: "Boutiques de la résidence, livraison villa, Wave/OM", product: "CITE", href: "/app/marketplace", requires: ["factures"], defaultActive: true },
  { key: "locations", label: "Locations", description: "Airbnb, séjours et accès temporaires", product: "CITE", href: "/app/rentals", defaultActive: true },
  { key: "cours", label: "Cours à domicile", description: "Profs validés par le syndic, packs de séances", product: "CITE", href: "/app/lessons", defaultActive: true },
  { key: "conciergerie", label: "Conciergerie", description: "Service premium 24/7", product: "CITE", href: "/app/concierge", defaultActive: true },
  { key: "communaute", label: "Communauté", description: "Événements, groupes, sondages entre voisins", product: "CITE", href: "/app/community", defaultActive: true },
  { key: "classifieds", label: "Petites annonces", description: "Ventes et recherches entre voisins vérifiés", product: "CITE", href: "/app/classifieds", defaultActive: true },
  { key: "maison", label: "Maison intelligente", description: "Porte, alarme, clim, eau — QR Maison", product: "CITE", href: "/app/maison", defaultActive: true },
  { key: "securite", label: "Sécurité avancée", description: "Plaques d'immatriculation, événements de sécurité", product: "CITE", href: "/app/security", defaultActive: true },
  { key: "assistant", label: "Assistant IA", description: "Chat + vocal FR/Wolof, résumé du matin", product: "CITE", href: "/app/assistant", defaultActive: true },
];

// ── SMART SCHOOL (clé par organisation) ────────────────────────
export const SCHOOL_MODULES: ModuleDef[] = [
  { key: "presence", label: "Présence & scans", description: "Flux vigile automatique : entrées/sorties, retards, journal", product: "SCHOOL", requires: [], defaultActive: true },
  { key: "prevenir", label: "Prévenir l'école", description: "Déclaration d'absence par les parents (l'alerte non-arrivée reste toujours active)", product: "SCHOOL", defaultActive: true },
  { key: "ou_est_enfant", label: "Où est l'enfant", description: "Statut en direct : entré, sorti, cantine, bus — issu des scans de présence", product: "SCHOOL", requires: ["presence"], defaultActive: true },
  { key: "cantine", label: "Cantine", description: "Scan cantine et abonnements", product: "SCHOOL", requires: ["presence"], defaultActive: true },
  { key: "bus", label: "Bus scolaire", description: "Montée/descente du bus et affectations", product: "SCHOOL", requires: ["presence"], defaultActive: true },
  { key: "boite_vocale", label: "Boîte vocale", description: "Messages vocaux de l'école aux parents", product: "SCHOOL", defaultActive: true },
  { key: "sortie_autonome", label: "Sortie autonome", description: "Autorisation de sortie seul, par enfant", product: "SCHOOL", requires: ["presence"], defaultActive: true },
];

// ── SMART BUSINESS (clé par organisation) ──────────────────────
export const BUSINESS_MODULES: ModuleDef[] = [
  { key: "employes", label: "Employés & boutiques", description: "Création des employés, unités boutiques, QR muraux", product: "BUSINESS", defaultActive: true },
  { key: "pointage", label: "Pointage", description: "QR mural + QR rotatif TOTP, selfie anti-triche, géolocalisation", product: "BUSINESS", requires: ["employes"], defaultActive: true },
  { key: "conges", label: "Congés & indisponibilités", description: "Déclaration et suivi des absences des employés", product: "BUSINESS", requires: ["employes"], defaultActive: true },
  { key: "paie", label: "Paie du mois", description: "Périodes de paie et lignes de paie — calculée sur les pointages", product: "BUSINESS", requires: ["pointage"], defaultActive: true },
];

export const ALL_MODULES: ModuleDef[] = [...CITE_MODULES, ...SCHOOL_MODULES, ...BUSINESS_MODULES];

const MODULES_BY_KEY = new Map(ALL_MODULES.map((m) => [m.key, m]));

export function getModuleDef(key: string): ModuleDef | undefined {
  return MODULES_BY_KEY.get(key);
}

export function productModules(product: ProductType): ModuleDef[] {
  return product === "CITE" ? CITE_MODULES : product === "SCHOOL" ? SCHOOL_MODULES : BUSINESS_MODULES;
}

// ── PACKS PRÉDÉFINIS (applicables en 1 clic, modifiables ensuite) ──
export type ModulePack = {
  key: string;
  label: string;
  description: string;
  product: ProductType;
  /** Modules laissés ACTIFS par le pack (les autres modules du produit passent à OFF,
      sauf les modules critiques — SOS etc. — qui restent toujours actifs). */
  modules: string[];
};

export const PACKS: ModulePack[] = [
  {
    key: "PACK_CITE_ESSENTIEL",
    label: "Pack Résidence Essentiel",
    description: "Le nécessaire du quotidien : invitations, personnel, factures, annonces, signalements, SOS.",
    product: "CITE",
    modules: ["invitations", "personnel", "factures", "annonces", "signalements", "sos"],
  },
  {
    key: "PACK_CITE_PREMIUM",
    label: "Pack Résidence Premium",
    description: "Essentiel + Marketplace, Conciergerie, Espaces communs, Communauté, Liste de courses et Petites annonces.",
    product: "CITE",
    modules: [
      "invitations", "personnel", "factures", "annonces", "signalements", "sos",
      "marketplace", "conciergerie", "espaces", "communaute", "courses", "classifieds",
    ],
  },
  {
    key: "PACK_SCHOOL_ESSENTIEL",
    label: "Pack École Essentiel",
    description: "Présence, Prévenir l'école, Où est l'enfant.",
    product: "SCHOOL",
    modules: ["presence", "prevenir", "ou_est_enfant"],
  },
  {
    key: "PACK_SCHOOL_COMPLET",
    label: "Pack École Complet",
    description: "Essentiel + Cantine, Bus, Boîte vocale.",
    product: "SCHOOL",
    modules: ["presence", "prevenir", "ou_est_enfant", "cantine", "bus", "boite_vocale"],
  },
  {
    key: "PACK_BUSINESS_ESSENTIEL",
    label: "Pack Commerce Essentiel",
    description: "Employés & boutiques et Pointage — l'essentiel du suivi du personnel.",
    product: "BUSINESS",
    modules: ["employes", "pointage"],
  },
  {
    key: "PACK_BUSINESS_COMPLET",
    label: "Pack Commerce Complet",
    description: "Employés & boutiques, Pointage, Congés, Paie.",
    product: "BUSINESS",
    modules: ["employes", "pointage", "conges", "paie"],
  },
];

export function getPack(key: string): ModulePack | undefined {
  return PACKS.find((p) => p.key === key);
}

// ── ÉTAT DES MODULES (merge défauts + lignes DB) ───────────────
/** États fusionnés : défaut du catalogue écrasé par les lignes explicites. */
export function mergeModuleStates(product: ProductType, rows: { moduleKey: string; enabled: boolean }[]): Record<string, boolean> {
  const states: Record<string, boolean> = {};
  for (const m of productModules(product)) states[m.key] = m.defaultActive;
  for (const row of rows) if (row.moduleKey in states) states[row.moduleKey] = row.enabled;
  // Un module critique ne peut JAMAIS être désactivé (base corrompue ou pack hostile).
  for (const m of productModules(product)) if (m.critical) states[m.key] = true;
  return states;
}

// ── VALIDATION DES DÉPENDANCES (pur) ───────────────────────────
export type DependencyIssue = { moduleKey: string; label: string; missing: { key: string; label: string }[] };

/** Modules qui deviendraient incohérents si `changedKey` passe à `newEnabled` dans `states`. */
export function dependencyIssues(product: ProductType, changedKey: string, newEnabled: boolean, states: Record<string, boolean>): DependencyIssue[] {
  const issues: DependencyIssue[] = [];
  const proposed = { ...states, [changedKey]: newEnabled };
  for (const m of productModules(product)) {
    if (!m.requires?.length) continue;
    if (m.key === changedKey) continue;
    const missing = m.requires
      .filter((r) => !proposed[r])
      .map((r) => ({ key: r, label: getModuleDef(r)?.label ?? r }));
    if (m.critical) continue; // jamais désactivé de toute façon
    // Incohérence seulement si le module dépendant reste actif alors qu'une
    // exigence s'éteint (activation : on exige qu'elles soient déjà actives).
    if (newEnabled === false && states[m.key] && missing.length > 0) {
      issues.push({ moduleKey: m.key, label: m.label, missing });
    }
    if (newEnabled === true && m.key === changedKey) {
      // géré par missingForEnable
    }
  }
  return issues;
}

/** Dépendances manquantes pour ACTIVER un module (activé lui-même inclus dans la simulation). */
export function missingForEnable(product: ProductType, key: string, states: Record<string, boolean>): { key: string; label: string }[] {
  const def = getModuleDef(key);
  if (!def?.requires?.length) return [];
  return def.requires
    .filter((r) => !states[r] && r !== key)
    .map((r) => ({ key: r, label: getModuleDef(r)?.label ?? r }));
}

/** Modules impactés par la DÉSACTIVATION de `key` (dépendants encore actifs). */
export function impactedByDisable(product: ProductType, key: string, states: Record<string, boolean>): ModuleDef[] {
  return productModules(product).filter(
    (m) => !m.critical && states[m.key] && m.requires?.includes(key) && m.key !== key
  );
}

/** États cibles d'un pack : modules du produit → pack.modules, critiques forcés ON. */
export function packTargetStates(pack: ModulePack, current: Record<string, boolean>): Record<string, boolean> {
  const target: Record<string, boolean> = { ...current };
  for (const m of productModules(pack.product)) {
    target[m.key] = pack.modules.includes(m.key) || Boolean(m.critical);
  }
  return target;
}

/** Liste les changements que l'application d'un pack va produire. */
/** Liste les changements que l'application d'un pack va produire. */
/** Liste les changements que l'application d'un pack va produire. */
export function packChanges(pack: ModulePack, current: Record<string, boolean>): { key: string; label: string; from: boolean; to: boolean }[] {
  const target = packTargetStates(pack, current);
  const changes: { key: string; label: string; from: boolean; to: boolean }[] = [];
  for (const m of productModules(pack.product)) {
    const from = Boolean(current[m.key]);
    const to = Boolean(target[m.key]);
    if (from !== to) {
      changes.push({ key: m.key, label: m.label, from, to });
    }
  }
  return changes;
}

// ── CLÉS D'ORGANISATION ────────────────────────────────────────
export function residenceOrgKey(residenceId: string): string {
  return `residence:${residenceId}`;
}
export function organisationOrgKey(orgId: string): string {
  return `organisation:${orgId}`;
}
export function parseOrgKey(orgKey: string): { kind: "residence" | "organisation"; id: string } | null {
  const m = orgKey.match(/^(residence|organisation):(.+)$/);
  if (!m) return null;
  return { kind: (m[1] ?? "residence") as "residence" | "organisation", id: m[2] ?? "" };
}

export const MODULE_OFF_MESSAGE = "Module non activé pour votre organisation";
