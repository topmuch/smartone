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
} as const;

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
