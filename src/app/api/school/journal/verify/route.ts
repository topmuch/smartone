// ─────────────────────────────────────────────────────────────
// SCHOOL — Vérification PUBLIQUE de l'authenticité d'un journal PDF.
// GET /api/school/journal/verify?v=<payload base64url>
// Le QR imprimé sur l'export PDF encode une empreinte (période, nombre de
// lignes, hashes de bord). Cette endpoint la revérifie contre la base :
// toute altération du document ou du journal décale l'empreinte → échec.
// Sans authentification : ne renvoie que le verdict et les métadonnées
// non sensibles (école, code carte, période, nombre de lignes).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { verifyScanChain } from "@/core/scan-journal";
import { dayBounds } from "@/core/school";

type Payload = {
  orgId: string;
  eleveId: string;
  du: string;
  au: string;
  lignes: number;
  firstHash: string;
  lastHash: string;
};

function parsePayload(raw: string): Payload | null {
  let payload: string;
  try {
    payload = Buffer.from(raw, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const parts = payload.split("|");
  if (parts.length !== 8 || parts[0] !== "SCH1") return null;
  const orgId = parts[1] ?? "";
  const eleveId = parts[2] ?? "";
  const du = parts[3] ?? "";
  const au = parts[4] ?? "";
  const lignes = parts[5] ?? "";
  const firstHash = parts[6] ?? "";
  const lastHash = parts[7] ?? "";
  if (!/^[0-9a-z]{6,30}$/.test(orgId) || !/^[0-9a-z]{6,30}$/.test(eleveId)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(du) || !/^\d{4}-\d{2}-\d{2}$/.test(au)) return null;
  if (!/^\d{1,6}$/.test(lignes)) return null;
  if (!/^[0-9a-f]{0,16}$/.test(firstHash) || !/^[0-9a-f]{0,16}$/.test(lastHash)) return null;
  return {
    orgId,
    eleveId,
    du,
    au,
    lignes: Number(lignes),
    firstHash,
    lastHash,
  };
}

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("v") ?? "";
  const p = parsePayload(raw);
  if (!p) return jsonError("Empreinte de vérification invalide", 400);

  const eleve = await db.eleve.findUnique({
    where: { id: p.eleveId },
    include: {
      organisation: { select: { name: true } },
      classe: { select: { name: true } },
    },
  });
  if (!eleve || eleve.organisationId !== p.orgId) return jsonError("Document inconnu : école ou élève introuvable", 404);

  const { start, end } = { start: dayBounds(p.du).start, end: dayBounds(p.au).end };
  const rows = await db.scans.findMany({
    where: {
      organisationId: p.orgId,
      sujetType: "ELEVE",
      sujetId: p.eleveId,
      direction: { in: ["ENTRY", "EXIT"] },
      result: "ACCEPTED",
      serverTime: { gte: start, lt: end },
    },
    orderBy: { serverTime: "asc" },
    select: { payloadHash: true },
  });

  const firstOk = (rows[0]?.payloadHash ?? "").slice(0, 12) === p.firstHash;
  const lastOk = (rows[rows.length - 1]?.payloadHash ?? "").slice(0, 12) === p.lastHash;
  const countOk = rows.length === p.lignes;
  const chain = await verifyScanChain(p.orgId);
  const authentique = firstOk && lastOk && countOk && chain.intact;

  return jsonOk({
    verdict: authentique ? "AUTHENTIQUE" : "ECHEC",
    checkedAt: new Date().toISOString(),
    document: {
      ecole: eleve.organisation.name,
      eleve: `${eleve.firstName} ${eleve.lastName}`,
      classe: eleve.classe.name,
      carteCode: eleve.carteCode,
      periode: `${p.du} au ${p.au}`,
      lignes: rows.length,
      lignesDeclarees: p.lignes,
    },
    verifications: {
      premiereLigne: firstOk,
      derniereLigne: lastOk,
      nombreDeLignes: countOk,
      chaineDeHachage: chain.intact,
    },
    message: authentique
      ? "Document authentique : l'empreinte correspond au journal scellé de l'école."
      : "Vérification échouée : ce document ne correspond pas au journal de l'école (ou a été altéré).",
  });
}
