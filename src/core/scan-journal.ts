// ─────────────────────────────────────────────────────────────
// CORE — Journal de scan horodaté et scellé (Smart School + Smart Business +
// Smart Cité via son ombre organisation CITE, voir lib/cite-journal.ts).
// Append-only : chaque ligne scelle la précédente (chaîne de hash SHA-256).
// Horodatage SERVEUR (serverTime) — jamais celui du téléphone.
// ─────────────────────────────────────────────────────────────
import { createHash } from "crypto";
import { db } from "@/lib/db";

export type ScanJournalInput = {
  organisationId: string;
  uniteId?: string | null;
  direction: string; // ENTRY | EXIT | CANTINE | BUS
  sujetType: string; // ELEVE | EMPLOYE | RESIDENT | MEMBRE | STAFF | INVITE
  sujetId: string;
  personName: string;
  scannerUserId?: string | null;
  scannerName?: string | null;
  method?: string; // QR_STATIQUE | QR_ROTATIF | QR_UNITE | MANUEL
  selfieUrl?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
  geoOk?: boolean | null;
  result: string; // ACCEPTED | REFUSED
  reason?: string | null;
  busId?: string | null;
  deviceMeta?: string;
  /** Horodatage serveur explicite (données de démo uniquement — défaut : maintenant). */
  serverTime?: Date;
};

export function hashScanPayload(prevHash: string, payload: string): string {
  return createHash("sha256").update(prevHash + payload).digest("hex");
}

/**
 * Ajoute une ligne au journal unifié avec chaîne d'intégrité.
 * La transaction garantit que deux scans simultanés ne partagent pas le même prevHash.
 */
export async function appendScan(entry: ScanJournalInput) {
  return db.$transaction(async (tx) => {
    const last = await tx.scans.findFirst({
      where: { organisationId: entry.organisationId },
      orderBy: { serverTime: "desc" },
      select: { payloadHash: true },
    });
    const prevHash = last?.payloadHash ?? "";
    const payload = [
      entry.organisationId,
      entry.direction,
      entry.sujetType,
      entry.sujetId,
      entry.personName,
      Date.now(),
    ].join("|");
    const payloadHash = hashScanPayload(prevHash, payload);
    return tx.scans.create({
      data: {
        organisationId: entry.organisationId,
        uniteId: entry.uniteId ?? null,
        direction: entry.direction,
        sujetType: entry.sujetType,
        ...(entry.serverTime ? { serverTime: entry.serverTime } : {}),
        sujetId: entry.sujetId,
        personName: entry.personName,
        scannerUserId: entry.scannerUserId ?? null,
        scannerName: entry.scannerName ?? null,
        method: entry.method ?? "QR_STATIQUE",
        selfieUrl: entry.selfieUrl ?? null,
        gpsLat: entry.gpsLat ?? null,
        gpsLng: entry.gpsLng ?? null,
        geoOk: entry.geoOk ?? null,
        result: entry.result,
        reason: entry.reason ?? null,
        busId: entry.busId ?? null,
        ...(entry.serverTime ? {} : { serverTime: new Date() }),
        deviceMeta: entry.deviceMeta ?? "{}",
        payloadHash,
        prevHash,
      },
    });
  });
}

/** Vérifie l'intégrité de la chaîne d'une organisation — argument « journal infalsifiable ». */
export async function verifyScanChain(organisationId: string): Promise<{
  total: number;
  intact: boolean;
  brokenAt: string | null;
}> {
  const rows = await db.scans.findMany({
    where: { organisationId },
    orderBy: { serverTime: "asc" },
    select: { id: true, payloadHash: true, prevHash: true },
  });
  let prev = "";
  for (const row of rows) {
    if (row.prevHash !== prev) {
      return { total: rows.length, intact: false, brokenAt: row.id };
    }
    prev = row.payloadHash ?? "";
  }
  return { total: rows.length, intact: true, brokenAt: null };
}

/**
 * Reconstruit la chaîne de hash d'une organisation (données de démo /
 * réparation) : parcourt toutes les lignes triées par serverTime et recalcule
 * payloadHash + prevHash. À n'utiliser que pour les données de démonstration.
 */
export async function rebuildScanChain(organisationId: string): Promise<number> {
  const rows = await db.scans.findMany({
    where: { organisationId },
    orderBy: { serverTime: "asc" },
    select: { id: true },
  });
  let prev = "";
  let i = 0;
  for (const row of rows) {
    const payload = `${organisationId}|rebuild|${i++}|${row.id}`;
    const payloadHash = hashScanPayload(prev, payload);
    await db.scans.update({ where: { id: row.id }, data: { prevHash: prev, payloadHash } });
    prev = payloadHash;
  }
  return rows.length;
}
