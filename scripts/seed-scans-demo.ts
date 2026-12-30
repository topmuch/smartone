/**
 * Seed de scans de démonstration Smart Business — chaîne de hash respectée.
 * Crée : journée d'hier complète (entrée dans la tolérance, sortie avec durée
 * + heures sup), entrée du jour avec retard 28 min, refus HORS_ZONE (~2,3 km),
 * refus GPS_REQUIS. Nom volontairement mal formaté (« fatou niang ») pour
 * prouver la normalisation d'affichage en FATOU NIANG.
 * Usage : DATABASE_URL=file:/home/z/my-project/db/custom.db bunx tsx scripts/seed-scans-demo.ts
 */
import { PrismaClient } from "@prisma/client";
import { createHash } from "crypto";
import { readFileSync } from "fs";

const db = new PrismaClient();

const ORG_ID = "cmyahaqfc0000sz946rn617rv";
const UNITE_ID = "cmyahaqjn0008sz9442bjnlxr";
const EMPLOYE_ID = "cmyahaqjo000asz9428s5imvt";

function hashScanPayload(prevHash: string, payload: string): string {
  return createHash("sha256").update(prevHash + payload).digest("hex");
}

function at(dayIso: string, h: number, m: number): Date {
  return new Date(`${dayIso}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`);
}

/** Petit JPEG 80x80 généré au préalable, sinon 1x1 minimal. */
function selfieDataUrl(): string {
  try {
    return `data:image/jpeg;base64,${readFileSync("/tmp/selfie-demo.jpg").toString("base64")}`;
  } catch {
    return "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";
  }
}

async function main() {
  // Nom volontairement minuscule : l'affichage doit le forcer en « FATOU NIANG ».
  const employe = await db.employe.findUnique({
    where: { id: EMPLOYE_ID },
    include: { user: { select: { id: true, name: true } } },
  });
  if (!employe) throw new Error("Employé démo introuvable");
  await db.user.update({ where: { id: employe.userId }, data: { name: "fatou niang" } });
  const nom = "fatou niang";

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const existing = await db.scans.count({ where: { organisationId: ORG_ID, uniteId: UNITE_ID } });
  if (existing > 0) {
    console.log("Scans démo déjà présents — rien à faire.");
    return;
  }

  const selfie = selfieDataUrl();
  const gps = { lat: 14.74134, lng: -17.51261 }; // ~12 m de la boutique
  const gpsFrai = { lat: 14.7589, lng: -17.4957 }; // ~2,3 km (hors zone)

  type Row = {
    serverTime: Date;
    direction: "ENTRY" | "EXIT";
    result: "ACCEPTED" | "REFUSED";
    reason?: string | null;
    selfieUrl?: string | null;
    gpsLat?: number | null;
    gpsLng?: number | null;
    geoOk?: boolean | null;
    deviceMeta?: string;
  };

  const rows: Row[] = [
    // Hier : journée complète — entrée dans la tolérance (8h14), sortie 21h05
    // → durée 12h51, heures sup 1h05 (fin d'affectation 20h).
    { serverTime: at(yesterday, 8, 14), direction: "ENTRY", result: "ACCEPTED", selfieUrl: selfie, gpsLat: gps.lat, gpsLng: gps.lng, geoOk: true, deviceMeta: JSON.stringify({ retardMinutes: 0 }) },
    { serverTime: at(yesterday, 12, 30), direction: "ENTRY", result: "REFUSED", reason: "GPS_REQUIS", deviceMeta: "{}" },
    { serverTime: at(yesterday, 21, 5), direction: "EXIT", result: "ACCEPTED", selfieUrl: selfie, gpsLat: gps.lat, gpsLng: gps.lng, geoOk: true, deviceMeta: "{}" },
    // Aujourd'hui : entrée avec retard 28 min (au-delà de la tolérance de 15).
    { serverTime: at(today, 8, 28), direction: "ENTRY", result: "ACCEPTED", selfieUrl: selfie, gpsLat: gps.lat, gpsLng: gps.lng, geoOk: true, deviceMeta: JSON.stringify({ retardMinutes: 28 }) },
    // Aujourd'hui : tentative hors zone (~2,3 km) — refus anti-triche.
    { serverTime: at(today, 12, 45), direction: "ENTRY", result: "REFUSED", reason: "HORS_ZONE", gpsLat: gpsFrai.lat, gpsLng: gpsFrai.lng, geoOk: false, deviceMeta: JSON.stringify({ distanceM: 2300, rayonM: 150 }) },
    // L'employée est encore dans la boutique : pas de sortie (présente).
  ];

  let prevHash = "";
  for (const r of rows) {
    const payload = [ORG_ID, r.direction, "EMPLOYE", EMPLOYE_ID, nom, Date.now()].join("|");
    const payloadHash = hashScanPayload(prevHash, payload);
    await db.scans.create({
      data: {
        organisationId: ORG_ID,
        uniteId: UNITE_ID,
        direction: r.direction,
        sujetType: "EMPLOYE",
        sujetId: EMPLOYE_ID,
        personName: nom,
        method: "QR_UNITE",
        selfieUrl: r.selfieUrl ?? null,
        gpsLat: r.gpsLat ?? null,
        gpsLng: r.gpsLng ?? null,
        geoOk: r.geoOk ?? null,
        result: r.result,
        reason: r.reason ?? null,
        serverTime: r.serverTime,
        deviceMeta: r.deviceMeta ?? "{}",
        payloadHash,
        prevHash,
      },
    });
    prevHash = payloadHash;
  }

  // Boutique ouverte aujourd'hui (premier pointage d'entrée).
  await db.statutBoutiqueJour.upsert({
    where: { uniteId_date: { uniteId: UNITE_ID, date: today } },
    create: { uniteId: UNITE_ID, date: today, statut: "OUVERTE", openedAt: at(today, 8, 28) },
    update: { statut: "OUVERTE", openedAt: at(today, 8, 28), alerteOuverture: false, alerteAbsence: false },
  });

  console.log(`Scans démo insérés pour ${today} et ${yesterday}.`);
}

main().finally(() => db.$disconnect());
