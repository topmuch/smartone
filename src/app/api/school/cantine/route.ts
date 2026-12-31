// ─────────────────────────────────────────────────────────────
// SCHOOL — CANTINE : abonnements des élèves (DIRECTEUR uniquement).
// GET    ?orgId → élèves actifs + abonnement (le cas échéant) + repas du jour
// POST   {orgId, eleveId, type: MENSUEL|JOURNALIER, mois?} → abonnement actif
// PATCH  {orgId, id, statut: ACTIVE|SUSPENDU} → suspend / réactive
// DELETE ?orgId&id → supprime l'abonnement
// Règles d'acceptation au scan (voir scan-cantine) :
//   MENSUEL    → mois (YYYY-MM) = mois courant Dakar
//   JOURNALIER → créé le jour courant Dakar (pass à la journée)
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { dakarDateStr, dayBounds } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

const TYPES = ["MENSUEL", "JOURNALIER"];
const STATUTS = ["ACTIVE", "SUSPENDU"];

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "cantine");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const today = dakarDateStr();
  const bounds = dayBounds(today);

  const [eleves, abonnements, repas] = await Promise.all([
    db.eleve.findMany({
      where: { organisationId: orgId, statut: "ACTIF" },
      select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.abonnementCantine.findMany({
      where: { eleve: { organisationId: orgId } },
      orderBy: { createdAt: "desc" },
    }),
    db.scans.findMany({
      where: {
        organisationId: orgId,
        sujetType: "ELEVE",
        direction: "CANTINE",
        result: "ACCEPTED",
        serverTime: { gte: bounds.start, lt: bounds.end },
      },
      select: { sujetId: true, serverTime: true },
      orderBy: { serverTime: "asc" },
    }),
  ]);

  const abonnementByEleve = new Map<string, (typeof abonnements)[number]>();
  for (const a of abonnements) {
    if (!abonnementByEleve.has(a.eleveId)) abonnementByEleve.set(a.eleveId, a);
  }
  const repasDuJour = new Map<string, string>();
  for (const s of repas) {
    repasDuJour.set(s.sujetId, s.serverTime.toISOString());
  }

  const elevesDto = eleves.map((e) => {
    const a = abonnementByEleve.get(e.id);
    return {
      id: e.id,
      name: `${e.firstName} ${e.lastName}`,
      classeName: e.classe.name,
      abonnement: a
        ? {
            id: a.id,
            type: a.type,
            mois: a.mois,
            statut: a.statut,
            createdAt: a.createdAt.toISOString(),
          }
        : null,
      repasAt: repasDuJour.get(e.id) ?? null,
    };
  });

  return jsonOk({
    date: today,
    eleves: elevesDto,
    compteurs: {
      total: eleves.length,
      abonnes: elevesDto.filter((e) => e.abonnement?.statut === "ACTIVE").length,
      servis: repasDuJour.size,
    },
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : "";
  const type = typeof body?.type === "string" ? body.type : "";
  if (!orgId || !eleveId) return jsonError("orgId et eleveId requis", 400);
  if (!TYPES.includes(type)) return jsonError("type invalide : MENSUEL ou JOURNALIER", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findFirst({
    where: { id: eleveId, organisationId: orgId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!eleve) return jsonError("Élève introuvable dans cette école", 404);

  let mois: string | null = null;
  if (type === "MENSUEL") {
    mois = typeof body?.mois === "string" && /^\d{4}-\d{2}$/.test(body.mois) ? body.mois : null;
    if (!mois) return jsonError("mois requis au format YYYY-MM pour un abonnement MENSUEL", 400);
  } else if (typeof body?.mois === "string" && body.mois) {
    return jsonError("Un abonnement JOURNALIER ne prend pas de mois", 400);
  }

  // Un seul abonnement actif par élève : on suspend les autres avant création.
  await db.abonnementCantine.updateMany({
    where: { eleveId, statut: "ACTIVE" },
    data: { statut: "SUSPENDU" },
  });
  const abonnement = await db.abonnementCantine.create({
    data: { eleveId, type, mois, statut: "ACTIVE" },
  });

  return jsonOk({
    abonnement: {
      id: abonnement.id,
      type: abonnement.type,
      mois: abonnement.mois,
      statut: abonnement.statut,
      createdAt: abonnement.createdAt.toISOString(),
    },
    eleve: { id: eleve.id, name: `${eleve.firstName} ${eleve.lastName}` },
  });
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const id = typeof body?.id === "string" ? body.id : "";
  const statut = typeof body?.statut === "string" ? body.statut : "";
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  if (!STATUTS.includes(statut)) return jsonError("statut invalide : ACTIVE ou SUSPENDU", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const existing = await db.abonnementCantine.findFirst({
    where: { id, eleve: { organisationId: orgId } },
    select: { id: true },
  });
  if (!existing) return jsonError("Abonnement introuvable dans cette école", 404);

  await db.abonnementCantine.update({ where: { id }, data: { statut } });
  return jsonOk({ id, statut });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const id = params.get("id");
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const existing = await db.abonnementCantine.findFirst({
    where: { id, eleve: { organisationId: orgId } },
    select: { id: true },
  });
  if (!existing) return jsonError("Abonnement introuvable dans cette école", 404);

  await db.abonnementCantine.delete({ where: { id } });
  return jsonOk({ deleted: true });
}
