/**
 * DTOs partagés entre les routes API gardien (/api/guard/*) et les écrans client.
 * Sérialisés en JSON (dates en chaînes ISO).
 */

export type GuardScanDto = {
  id: string;
  personName: string;
  personType: string; // MEMBER | GUEST | DELIVERY | ARTISAN
  direction: string; // ENTRY | EXIT
  result: string; // AUTHORIZED | DENIED | EXPIRED
  logementName: string;
  scannedByName: string | null;
  createdAt: string; // ISO
};

export type GuardInvitationDto = {
  id: string;
  guestName: string;
  type: string; // GUEST | FAMILLE | DELIVERY | ARTISAN
  status: string; // ACTIVE | USED | EXPIRED | REVOKED
  startAt: string; // ISO
  endAt: string; // ISO
  note: string | null;
  maxUses: number;
  usedCount: number;
  plate: string | null;
  persons: number;
  vehicleAccess: boolean;
  entryAt: string | null;
  exitAt: string | null;
  batchId: string | null;
  codeSecours: string | null;
  logementName: string;
};
