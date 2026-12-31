export const ROLES = {
  RESIDENT: "RESIDENT",
  GUARD: "GUARD",
  MANAGER: "MANAGER",
  SUPERADMIN: "SUPERADMIN",
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

export const MEMBER_TYPES = {
  RESIDENT: "RESIDENT",
  CONJOINT: "CONJOINT",
  ENFANT: "ENFANT",
  PERSONNEL: "PERSONNEL",
} as const;

export const MEMBER_TYPE_LABELS: Record<string, string> = {
  RESIDENT: "Résident",
  CONJOINT: "Conjoint",
  ENFANT: "Enfant",
  PERSONNEL: "Personnel de maison",
};

export const INVITATION_TYPES = {
  GUEST: "GUEST",
  FAMILLE: "FAMILLE",
  DELIVERY: "DELIVERY",
  ARTISAN: "ARTISAN",
} as const;

export const INVITATION_TYPE_LABELS: Record<string, string> = {
  GUEST: "Invité",
  FAMILLE: "Famille",
  DELIVERY: "Livreur",
  ARTISAN: "Technicien",
};

export const INVITATION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  USED: "Utilisée",
  EXPIRED: "Expirée",
  REVOKED: "Révoquée",
  A_VENIR: "À venir",
  JAMAIS_VENU: "Jamais venu",
};

/** Livreur : fenêtre MAXIMALE (le résident peut choisir moins ; sans fenêtre
 *  saisie, le QR instantané reste valable DELIVERY_QR_MINUTES). */
export const DELIVERY_WINDOW_MAX_MINUTES = 30;

/** Règle d'accès par type de visiteur — affichée au résident sous le sélecteur
 *  et rappelée au vigile au moment du scan. */
export const INVITATION_TYPE_RULES: Record<string, string> = {
  GUEST: "Invité : fenêtre définie par vous, accès à la villa — 1 entrée + 1 sortie maximum.",
  FAMILLE: "Famille : fenêtre définie par vous, accès à la villa — 1 entrée + 1 sortie maximum.",
  DELIVERY: "Livreur : fenêtre de 30 minutes maximum, accès limité à la porte — pas d'accès à la villa.",
  ARTISAN: "Technicien : fenêtre définie par vous — le vigile doit vous appeler avant de laisser entrer.",
};

/** Mots-clés « personne qui vient régulièrement » : si une invitation les
 *  contient (nom ou note), le résident est orienté vers « Mon personnel »
 *  (carte QR permanente) plutôt qu'un QR d'invitation ponctuel. */
export const PERSONNEL_KEYWORDS = [
  "ménage",
  "menage",
  "femme de ménage",
  "chauffeur",
  "gardien",
  "nounou",
  "cuisin",
  "jardin",
  "majordome",
  "nettoyage",
  "menagère",
  "menagere",
  "bonne à tout faire",
  "sécurité privée",
];

export const SCAN_DIRECTIONS = {
  ENTRY: "ENTRY",
  EXIT: "EXIT",
} as const;

export const SCAN_RESULTS = {
  AUTHORIZED: "AUTHORIZED",
  DENIED: "DENIED",
  EXPIRED: "EXPIRED",
} as const;

export const SERVICE_CATEGORIES = {
  ARTISAN: "ARTISAN",
  ADDRESS: "ADDRESS",
  DOCTOR: "DOCTOR",
  PHARMACY: "PHARMACY",
} as const;

export const SERVICE_CATEGORY_LABELS: Record<string, string> = {
  ARTISAN: "Artisans vérifiés",
  ADDRESS: "Bonnes adresses",
  DOCTOR: "Médecins",
  PHARMACY: "Pharmacies",
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  RECEIVED: "Reçu",
  IN_PROGRESS: "En cours",
  RESOLVED: "Résolu",
};

export const NOTIFICATION_TYPES = {
  INFO: "INFO",
  CHILD_HOME: "CHILD_HOME",
  SECURITY: "SECURITY",
  ANNOUNCEMENT: "ANNOUNCEMENT",
  REPORT: "REPORT",
  INVITATION: "INVITATION",
  RESERVATION: "RESERVATION",
  FACTURE: "FACTURE",
  CONCIERGERIE: "CONCIERGERIE",
  LESSON: "LESSON",
  SOS: "SOS",
  CLASSIFIED: "CLASSIFIED",
  STAFF: "STAFF",
  MARKETPLACE: "MARKETPLACE",
  COMMUNITY: "COMMUNITY",
  MAISON: "MAISON",
  VISITEUR: "VISITEUR",
} as const;

export const STAFF_TYPES = {
  NOUNOU: "NOUNOU",
  FEMME_DE_MENAGE: "FEMME_DE_MENAGE",
  CHAUFFEUR: "CHAUFFEUR",
  CUISINIER: "CUISINIER",
  JARDINIER: "JARDINIER",
} as const;

export const STAFF_TYPE_LABELS: Record<string, string> = {
  NOUNOU: "Nounou",
  FEMME_DE_MENAGE: "Femme de ménage",
  CHAUFFEUR: "Chauffeur",
  CUISINIER: "Cuisinier",
  JARDINIER: "Jardinier",
};

export const CLASSIFIED_CATEGORIES = {
  VENTE: "VENTE",
  DON: "DON",
  RECHERCHE: "RECHERCHE",
  SERVICE: "SERVICE",
  NOUNOU: "NOUNOU",
} as const;

export const CLASSIFIED_CATEGORY_LABELS: Record<string, string> = {
  VENTE: "Vente",
  DON: "Don",
  RECHERCHE: "Recherche",
  SERVICE: "Service",
  NOUNOU: "Nounou / Personnel recommandé",
};

export const FACTURE_TYPES = {
  CHARGES: "CHARGES",
  EAU: "EAU",
  ELECTRICITE: "ELECTRICITE",
} as const;

export const FACTURE_TYPE_LABELS: Record<string, string> = {
  CHARGES: "Charges résidence",
  EAU: "Eau",
  ELECTRICITE: "Électricité",
};

export const COURS_CATEGORIES = {
  MATHS: "MATHS",
  FRANCAIS: "FRANCAIS",
  ANGLAIS: "ANGLAIS",
  PIANO: "PIANO",
  SPORT: "SPORT",
  YOGA: "YOGA",
  NATATION: "NATATION",
} as const;

export const COURS_CATEGORY_LABELS: Record<string, string> = {
  MATHS: "Maths",
  FRANCAIS: "Français",
  ANGLAIS: "Anglais",
  PIANO: "Piano",
  SPORT: "Sport",
  YOGA: "Yoga",
  NATATION: "Natation enfants",
};

export const CONCIERGE_CATEGORIES = {
  CHAUFFEUR: "CHAUFFEUR",
  RESTAURANT: "RESTAURANT",
  FLEURS: "FLEURS",
  PRESSING: "PRESSING",
  BILLETS: "BILLETS",
  AUTRE: "AUTRE",
} as const;

export const CONCIERGE_CATEGORY_LABELS: Record<string, string> = {
  CHAUFFEUR: "Chauffeur aéroport",
  RESTAURANT: "Réserver un resto",
  FLEURS: "Fleurs",
  PRESSING: "Pressing urgent",
  BILLETS: "Billets",
  AUTRE: "Autre demande",
};

export const CONCIERGE_STATUS_LABELS: Record<string, string> = {
  RECUE: "Reçue",
  EN_COURS: "En cours",
  DEVIS_PROPOSE: "Devis proposé",
  VALIDEE: "Validée & payée",
  TERMINEE: "Terminée",
  ANNULEE: "Annulée",
};

/** Nombre max de réservations actives simultanées par logement (tous espaces confondus). */
export const MAX_ACTIVE_RESERVATIONS = 2;

/** Heures avant le début du créneau au-delà desquelles l'annulation est gratuite. */
export const CANCEL_FREE_HOURS = 2;

/** Durée de la pénalité de réservation après annulation tardive. */
export const PENALTY_HOURS = 48;

/** Préfixe de tous les QR codes SmartOne : SMART1|M:<id> / SMART1|H:<code> / SMART1|I:<code> */
export const QR_PREFIX = "SMART1";

// ─────────────────────────────────────────────────────────────
// MODULE 8 — MAISON INTELLIGENTE
// ─────────────────────────────────────────────────────────────

export const MAISON_DEVICE_TYPES = {
  PORTE: "PORTE",
  PORTAIL: "PORTAIL",
  ALARME: "ALARME",
  CAMERA: "CAMERA",
  CLIM: "CLIM",
  EAU: "EAU",
  LUMIERES: "LUMIERES",
} as const;

export const MAISON_DEVICE_LABELS: Record<string, string> = {
  PORTE: "Porte principale",
  PORTAIL: "Portail d'entrée",
  ALARME: "Alarme",
  CAMERA: "Caméra",
  CLIM: "Climatisation",
  EAU: "Vanne d'eau",
  LUMIERES: "Éclairage",
};

export const MAISON_STATE_LABELS: Record<string, string> = {
  VERROUILLEE: "Verrouillée",
  OUVERTE: "Ouverte",
  FERME: "Fermé",
  OUVERT: "Ouvert",
  ACTIVEE: "Activée",
  DESACTIVEE: "Désactivée",
  EN_LIGNE: "En ligne",
  HORS_LIGNE: "Hors ligne",
  ALLUMEE: "Allumée",
  ETEINTE: "Éteinte",
  OUVERTE_EAU: "Ouverte",
  COUPEE: "Coupée",
  ALLUMEES: "Allumées",
  ETEINTES: "Éteintes",
};

export const MAISON_SOURCE_LABELS: Record<string, string> = {
  APP: "Depuis l'app",
  QR: "QR à la guérite",
  MODE_ABSENT: "Mode Absent",
  GARDIEN: "Gardien",
};

export const SOS_TYPES = {
  SANTE: "SANTE",
  DISCRET: "DISCRET",
  AGRESSION: "AGRESSION",
  INCENDIE: "INCENDIE",
} as const;

export const SOS_TYPE_LABELS: Record<string, string> = {
  SANTE: "SOS Santé",
  DISCRET: "SOS discret",
  AGRESSION: "SOS agression",
  INCENDIE: "SOS incendie",
};

// ─────────────────────────────────────────────────────────────
// MODULE 10 — MARKETPLACE
// ─────────────────────────────────────────────────────────────

export const BOUTIQUE_CATEGORIES = {
  SUPERETTE: "SUPERETTE",
  BOULANGERIE: "BOULANGERIE",
  BOUCHERIE: "BOUCHERIE",
  POISSONNERIE: "POISSONNERIE",
  PHARMACIE: "PHARMACIE",
  AUTRE: "AUTRE",
} as const;

export const BOUTIQUE_CATEGORY_LABELS: Record<string, string> = {
  SUPERETTE: "Supérette",
  BOULANGERIE: "Boulangerie",
  BOUCHERIE: "Boucherie",
  POISSONNERIE: "Poissonnerie",
  PHARMACIE: "Pharmacie",
  AUTRE: "Autre",
};

export const COMMANDE_STATUTS = {
  A_CONFIRMER: "A_CONFIRMER",
  PAYEE: "PAYEE",
  EN_PREPARATION: "EN_PREPARATION",
  PRETE: "PRETE",
  EN_LIVRAISON: "EN_LIVRAISON",
  LIVREE: "LIVREE",
  ANNULEE: "ANNULEE",
} as const;

export const COMMANDE_STATUT_LABELS: Record<string, string> = {
  A_CONFIRMER: "À confirmer (paiement)",
  PAYEE: "Payée",
  EN_PREPARATION: "En préparation",
  PRETE: "Prête",
  EN_LIVRAISON: "En livraison",
  LIVREE: "Livrée",
  ANNULEE: "Annulée",
};

// ─────────────────────────────────────────────────────────────
// MODULE 11 — COMMUNAUTÉ
// ─────────────────────────────────────────────────────────────

export const EVENEMENT_CATEGORIES = {
  FETE: "FETE",
  SPORT: "SPORT",
  YOGA: "YOGA",
  VIDE_GRENIER: "VIDE_GRENIER",
  CULTURE: "CULTURE",
  AUTRE: "AUTRE",
} as const;

export const EVENEMENT_CATEGORY_LABELS: Record<string, string> = {
  FETE: "Fête",
  SPORT: "Sport",
  YOGA: "Yoga",
  VIDE_GRENIER: "Vide-grenier",
  CULTURE: "Culture",
  AUTRE: "Autre",
};

export const GROUPE_THEMES = {
  SPORT: "SPORT",
  MAMANS: "MAMANS",
  RUNNING: "RUNNING",
  CULTURE: "CULTURE",
  VOISINS: "VOISINS",
  AUTRE: "AUTRE",
} as const;

export const GROUPE_THEME_LABELS: Record<string, string> = {
  SPORT: "Sport",
  MAMANS: "Mamans",
  RUNNING: "Running",
  CULTURE: "Culture",
  VOISINS: "Voisins",
  AUTRE: "Autre",
};

// ─────────────────────────────────────────────────────────────
// MODULE 13 — GESTION LOCATIVE
// ─────────────────────────────────────────────────────────────

export const SEJOUR_STATUTS = {
  A_VENIR: "A_VENIR",
  EN_COURS: "EN_COURS",
  TERMINE: "TERMINE",
  ANNULE: "ANNULE",
} as const;

export const SEJOUR_STATUT_LABELS: Record<string, string> = {
  A_VENIR: "À venir",
  EN_COURS: "En cours",
  TERMINE: "Terminé",
  ANNULE: "Annulé",
};

/** QR livreur : valable 15 minutes par défaut (fenêtre saisie : 30 minutes max), une seule entrée + une sortie. */
export const DELIVERY_QR_MINUTES = 15;

export const DAKAR_NEIGHBORHOODS = [
  "Almadies",
  "Ngor",
  "Mermoz",
  "Fann",
  "Yoff",
  "Ouakam",
  "Virage",
  "Les Almadies Nord",
];
