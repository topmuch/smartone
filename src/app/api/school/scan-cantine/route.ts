// ─────────────────────────────────────────────────────────────
// SCHOOL — LE SCAN CANTINE (GARDIEN | DIRECTEUR de l'organisation).
// Le vigile scanne la carte élève à la cantine. Le repas est ACCEPTÉ si
// l'élève a un abonnement actif, REFUSÉ sinon (double-service bloqué).
//   MENSUEL actif  → mois (YYYY-MM) = mois courant Dakar
//   JOURNALIER actif → créé le jour courant Dakar (pass à la journée)
// Chaque scan (accepté OU refusé) est journalisé via appendScan (horodatage
// serveur, journal infalsifiable) — direction « CANTINE ».
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import { dakarDateStr, dayBounds, formatHHhMM } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

type ScanCantineResponse = {
  status: "ACCEPTED" | "REFUSED";
  reason?: string;
  eleve: { id: string; firstName: string; lastName: string; sexe: "M" | "F"; photoUrl: string | null; classeName: string; carteCode: string } | null;
  abonnement: { type: string; mois: string | null } | null;
  repasAt?: string;
  /** Bloc 2 point 17 — solde affiché plein écran (assumption documentée). */
  repasRestants?: number | null;
  /** Bloc 2 point 17 — ISO du service déjà effectué aujourd'hui. */
  dejaAt?: string;
};

/** Solde d'un abonnement MENSUEL : nombre de jours d'école (lun-ven) restants
 *  dans le mois de Dakar. Le repas du jour est décompté une fois servi.
 *  (Hypothèse assumée : l'abonnement mensuel est illimité — le « solde »
 *  affiché au vigile correspond aux repas restants du mois courant.) */
function repasRestantsMensuel(today: string): number {
  const [y, m, d] = today.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const date = new Date(Date.UTC(y, m - 1, d));
  const end = new Date(Date.UTC(y, m, 0));
  let count = 0;
  while (date <= end) {
    const dow = date.getUTCDay();
    if (dow >= 1 && dow <= 5) count++;
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return count;
}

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
  const moduleError = await requireModule(organisationOrgKey(orgId), "cantine");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["GARDIEN", "DIRECTEUR"], user.role);
  if (err) return err;

  const code = extractCode(rawCode).toUpperCase();
  const today = dakarDateStr();
  const bounds = dayBounds(today);
  const moisCourant = today.slice(0, 7);

  const eleve = await db.eleve.findFirst({
    where: { carteCode: code, organisationId: orgId },
    include: { classe: { select: { name: true } } },
  });
  if (!eleve) {
    await appendScan({
      organisationId: orgId,
      direction: "CANTINE",
      sujetType: "ELEVE",
      sujetId: `INCONNU:${code.slice(0, 60)}`,
      personName: code.slice(0, 40) || "Code inconnu",
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: "Code inconnu dans cette école",
    });
    return jsonOk({ status: "REFUSED", reason: "Code inconnu dans cette école", eleve: null, abonnement: null });
  }
  if (eleve.statut !== "ACTIF") {
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "CANTINE",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: "Élève sorti de l'école",
    });
    return jsonOk({
      status: "REFUSED",
      reason: "Élève sorti de l'école",
      eleve: eleveDto(eleve),
      abonnement: null,
    });
  }

  // Abonnement actif applicable aujourd'hui ?
  const abonnement = await db.abonnementCantine.findFirst({
    where: { eleveId: eleve.id, statut: "ACTIVE" },
    orderBy: { createdAt: "desc" },
  });
  const mensuelValide = Boolean(abonnement?.type === "MENSUEL" && abonnement.mois === moisCourant);
  const journalierValide = Boolean(
    abonnement?.type === "JOURNALIER" &&
      dakarDateStr(abonnement.createdAt) === today
  );

  const eleveInfo = eleveDto(eleve);
  const abonnementDto = abonnement
    ? { type: abonnement.type, mois: abonnement.mois }
    : null;

  if (!abonnement || (!mensuelValide && !journalierValide)) {
    const raison = !abonnement
      ? "Aucun abonnement cantine actif"
      : abonnement.type === "MENSUEL"
        ? `Abonnement mensuel inactif pour ${moisCourant}`
        : "Pass journalier périmé (valable le jour de sa création)";
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "CANTINE",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: raison,
    });
    // Bloc 2 point 17 — motif affiché « Solde insuffisant » plein écran rouge.
    return jsonOk({ status: "REFUSED", reason: raison, eleve: eleveInfo, abonnement: abonnementDto, repasRestants: 0 });
  }

  // Anti double-service : un seul repas ACCEPTED par jour.
  const deja = await db.scans.findFirst({
    where: {
      organisationId: orgId,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      direction: "CANTINE",
      result: "ACCEPTED",
      serverTime: { gte: bounds.start, lt: bounds.end },
    },
    select: { serverTime: true },
  });
  if (deja) {
    const raison = `Repas déjà servi à ${formatHHhMM(deja.serverTime)}`;
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "CANTINE",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: raison,
    });
    return jsonOk({
      status: "REFUSED",
      reason: raison,
      eleve: eleveInfo,
      abonnement: abonnementDto,
      dejaAt: deja.serverTime.toISOString(),
      repasRestants: abonnement.type === "MENSUEL" ? repasRestantsMensuel(today) - 1 : 0,
    });
  }

  const now = new Date();
  await appendScan({
    organisationId: orgId,
    uniteId: eleve.classeId,
    direction: "CANTINE",
    sujetType: "ELEVE",
    sujetId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    scannerUserId: user.id,
    scannerName: user.name,
    method,
    result: "ACCEPTED",
    deviceMeta: JSON.stringify({ abonnementType: abonnement.type, ...(abonnement.mois ? { mois: abonnement.mois } : {}) }),
  });

  return jsonOk({
    status: "ACCEPTED",
    eleve: eleveInfo,
    abonnement: abonnementDto,
    repasAt: now.toISOString(),
    repasRestants:
      abonnement.type === "MENSUEL" ? Math.max(0, repasRestantsMensuel(today) - 1) : 0,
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
