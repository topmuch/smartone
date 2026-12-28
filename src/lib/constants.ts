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
  DELIVERY: "DELIVERY",
  ARTISAN: "ARTISAN",
} as const;

export const INVITATION_TYPE_LABELS: Record<string, string> = {
  GUEST: "Invité",
  DELIVERY: "Livreur",
  ARTISAN: "Artisan",
};

export const INVITATION_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Actif",
  USED: "Utilisé",
  EXPIRED: "Expiré",
  REVOKED: "Révoqué",
};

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

/** QR livreur : valable 15 minutes, une seule utilisation. */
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
