// ─────────────────────────────────────────────────────────────
// SCHOOL — LE SCAN BUS (GARDIEN | DIRECTEUR de l'organisation).
// Montée / descendue de l'élève au bus scolaire. La montée est REFUSÉE si
// l'élève n'est pas affecté au bus scanné (sécurité : pas de bus au hasard).
// Chaque scan (accepté OU refusé) est journalisé via appendScan (horodatage
// serveur, journal infalsifiable) — direction « BUS ».
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { desactiverUrgenceSiActive } from "@/core/cameleon";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import { accordF, dayBounds, dakarDateStr, formatHHhMM, notifierParentsScanEleve } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

type ScanBusResponse = {
  status: "ACCEPTED" | "REFUSED";
  reason?: string;
  eleve: { id: string; firstName: string; lastName: string; sexe: "M" | "F"; photoUrl: string | null; classeName: string; carteCode: string } | null;
  bus: { id: string; name: string } | null;
  arret?: string | null;
  sens?: "MONTÉE" | "DESCENTE";
  scanAt?: string;
  alerteParent?: { envoyee: boolean; tuteur: string | null; heure: string } | null;
};

/** Extrait le code utile d'un contenu de QR (accepte l'URL publique /e/<code>). */
function extractCode(raw: string): string {
  const value = raw.trim();
  const idx = value.lastIndexOf("/e/");
  if (idx >= 0) {
    try {
      return decodeURIComponent(value.slice(idx + 3)).trim();
    } catch {
      return value.slice(idx + 3).trim();
    }
  }
  return value;
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const rawCode = typeof body?.code === "string" ? body.code.trim() : "";
  if (!rawCode) return jsonError("code requis", 400);
  const method = body?.method === "MANUEL" ? "MANUEL" : "QR_STATIQUE";
  const busId = typeof body?.busId === "string" ? body.busId.trim() : "";

  // Résolution de l'organisation : body.orgId, sinon l'unique école du vigile.
  let orgId = typeof body?.orgId === "string" ? body.orgId : null;
  if (!orgId) {
    const memberships = await db.membreOrganisation.findMany({
      where: { userId: user.id, status: "ACTIVE", role: { in: ["GARDIEN", "DIRECTEUR"] } },
      include: { organisation: { select: { type: true } } },
    });
    const schools = memberships.filter((m) => m.organisation.type === "SCHOOL");
    if (schools.length === 1) orgId = schools[0]?.organisationId ?? null;
    else return jsonError("Précisez l'organisation (orgId) — plusieurs écoles possibles", 400);
  }
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "bus");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["GARDIEN", "DIRECTEUR"], user.role);
  if (err) return err;

  const code = extractCode(rawCode).toUpperCase();
  const today = dakarDateStr();
  const bounds = dayBounds(today);

  // Bus obligatoire : le vigile sélectionne le bus avant de scanner.
  const bus = busId
    ? await db.bus.findFirst({ where: { id: busId, organisationId: orgId }, select: { id: true, name: true } })
    : null;
  if (busId && !bus) return jsonError("Bus introuvable dans cette école", 404);
  if (!bus) return jsonError("Sélectionnez le bus avant de scanner", 400);

  const eleve = await db.eleve.findFirst({
    where: { carteCode: code, organisationId: orgId },
    include: { classe: { select: { name: true } } },
  });

  const refuser = async (raison: string, eleveDtoValue: ReturnType<typeof eleveDto> | null = null) => {
    await appendScan({
      organisationId: orgId,
      ...(eleve?.classeId ? { uniteId: eleve.classeId } : {}),
      direction: "BUS",
      sujetType: "ELEVE",
      sujetId: eleve ? eleve.id : `INCONNU:${code.slice(0, 60)}`,
      personName: eleve ? `${eleve.firstName} ${eleve.lastName}` : code.slice(0, 40) || "Code inconnu",
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: raison,
      deviceMeta: JSON.stringify({ busId: bus.id, busName: bus.name }),
    });
    return jsonOk({ status: "REFUSED", reason: raison, eleve: eleveDtoValue, bus });
  };

  if (!eleve) return refuser("Code inconnu dans cette école");
  if (eleve.statut !== "ACTIF") return refuser("Élève sorti de l'école", eleveDto(eleve));

  const affectation = await db.affectationBus.findFirst({
    where: { eleveId: eleve.id, busId: bus.id },
    select: { id: true, arret: true },
  });
  if (!affectation) return refuser(`${eleve.firstName} n'est pas affecté au bus ${bus.name}`, eleveDto(eleve));

  // État du jour : nombre de passages ACCEPTED de cet élève dans CE bus.
  // Alternance : 0 passage → MONTÉE, 1 → DESCENTE, 2 → MONTÉE, etc.
  const passages = await db.scans.count({
    where: {
      organisationId: orgId,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      direction: "BUS",
      result: "ACCEPTED",
      serverTime: { gte: bounds.start, lt: bounds.end },
      deviceMeta: { contains: bus.id },
    },
  });
  const isDescente = passages % 2 === 1;
  const now = new Date();
  await appendScan({
    organisationId: orgId,
    uniteId: eleve.classeId,
    direction: "BUS",
    sujetType: "ELEVE",
    sujetId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    scannerUserId: user.id,
    scannerName: user.name,
    method,
    result: "ACCEPTED",
    deviceMeta: JSON.stringify({ busId: bus.id, busName: bus.name, sens: isDescente ? "DESCENTE" : "MONTÉE", arret: affectation.arret }),
  });

  // Mode caméléon : l'enfant est scanné (montée/descente) → urgence coupée.
  await desactiverUrgenceSiActive(eleve.id, "SCAN").catch(() => undefined);

  // Bloc 2 point 18 — alerte aux parents à CHAQUE scan bus (montée ET descente),
  // via le moteur d'alertes partagé du core (règle 19), avec preuve d'envoi.
  const ef = accordF(eleve.sexe);
  const heure = formatHHhMM(now);
  const titreBus = isDescente
    ? `🚌 ${eleve.firstName} ${eleve.lastName} est descendu${ef} du bus ${bus.name} à ${heure}`
    : `🚌 ${eleve.firstName} ${eleve.lastName} est monté${ef} dans le bus ${bus.name} à ${heure}`;
  const alerteParent = await notifierParentsScanEleve(eleve.id, titreBus);

  return jsonOk({
    status: "ACCEPTED",
    eleve: eleveDto(eleve),
    bus,
    arret: affectation.arret,
    sens: isDescente ? "DESCENTE" : "MONTÉE",
    scanAt: now.toISOString(),
    alerteParent,
  });
}

function eleveDto(eleve: {
  id: string;
  firstName: string;
  lastName: string;
  sexe: string;
  photoUrl: string | null;
  carteCode: string;
  classe: { name: string };
}) {
  return {
    id: eleve.id,
    firstName: eleve.firstName,
    lastName: eleve.lastName,
    sexe: eleve.sexe === "M" ? ("M" as const) : ("F" as const),
    photoUrl: eleve.photoUrl,
    classeName: eleve.classe.name,
    carteCode: eleve.carteCode,
  };
}
