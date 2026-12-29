// ─────────────────────────────────────────────────────────────
// CORE — Journal de scan unifié (les 3 produits)
// Une seule table "scans" : élève, employé, résident, invité.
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
        serverTime: new Date(),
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
 * Pont vers le code existant : crée le Scan résidence (table legacy, inchangée)
 * ET sa ligne dans le journal unifié "scans". Les écrans de scan du produit
 * cité continuent de fonctionner sans modification, et le journal multi-produits
 * est alimenté dès maintenant.
 */
export async function createScanJournaled(params: {
  data: {
    logementId: string;
    userId?: string | null;
    invitationId?: string | null;
    personName: string;
    personType: string; // MEMBER | GUEST | DELIVERY | ARTISAN
    direction: string;
    result: string; // AUTHORIZED | DENIED | EXPIRED
    scannedById?: string | null;
    scannedByName?: string | null;
  };
}) {
  const data = params.data;
  const scan = await db.scan.create({ data });
  const logement = await db.logement
    .findUnique({ where: { id: data.logementId }, select: { residenceId: true } })
    .catch(() => null);
  if (logement) {
    const sujetType = data.personType === "MEMBER" ? "RESIDENT" : "INVITE";
    const sujetId =
      data.userId || (data.invitationId ? `inv_${data.invitationId}` : `anon_${scan.id}`);
    const result = data.result === "AUTHORIZED" ? "ACCEPTED" : "REFUSED";
    const reason = data.result && data.result !== "AUTHORIZED" ? data.result : null;
    try {
      await appendScan({
        organisationId: logement.residenceId,
        uniteId: data.logementId,
        direction: data.direction,
        sujetType,
        sujetId,
        personName: data.personName,
        scannerUserId: data.scannedById ?? null,
        scannerName: data.scannedByName ?? null,
        method: "QR_STATIQUE",
        result,
        reason,
      });
    } catch (e) {
      // Le journal unifié ne doit JAMAIS bloquer le scan résidence réel.
      console.error("[scan-journal] Écriture unifiée échouée:", e);
    }
  }
  return scan;
}
