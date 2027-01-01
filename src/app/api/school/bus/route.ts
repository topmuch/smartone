// ─────────────────────────────────────────────────────────────
// SCHOOL — BUS SCOLAIRE : flotte + affectations élèves (DIRECTEUR uniquement).
// GET    ?orgId → buses (avec élèves affectés) + élèves non affectés
// POST   {orgId, action:"create-bus", name, chauffeur?, phone?}
// POST   {orgId, action:"assign", busId, eleveId, arret?}
// POST   {orgId, action:"unassign", affectationId}
// PATCH  {orgId, id, name?, chauffeur?, phone?}
// DELETE ?orgId&id → supprime le bus et ses affectations
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { libelleClasse } from "@/core/school";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";

function str(value: unknown, max = 120): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "bus");
  if (moduleError) return moduleError;
  // GARDIEN : lecture seule (sélecteur du poste vigile) — écritures réservées DIRECTEUR.
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "GARDIEN"], user.role);
  if (err) return err;

  const [buses, eleves] = await Promise.all([
    db.bus.findMany({
      where: { organisationId: orgId },
      include: {
        affectations: {
          include: { eleve: { select: { firstName: true, lastName: true, classe: { select: { name: true } } } } },
          orderBy: { eleve: { lastName: "asc" } },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    db.eleve.findMany({
      where: { organisationId: orgId, statut: "ACTIF" },
      select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } } },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
  ]);

  const affecteIds = new Set(buses.flatMap((b) => b.affectations.map((a) => a.eleveId)));

  return jsonOk({
    buses: buses.map((b) => ({
      id: b.id,
      name: b.name,
      chauffeur: b.chauffeur,
      phone: b.phone,
      affectations: b.affectations.map((a) => ({
        id: a.id,
        eleveId: a.eleveId,
        eleveName: `${a.eleve.firstName} ${a.eleve.lastName}`,
        classeName: libelleClasse(a.eleve.classe.name),
        arret: a.arret,
      })),
    })),
    elevesNonAffectes: eleves
      .filter((e) => !affecteIds.has(e.id))
      .map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}`, classeName: libelleClasse(e.classe.name) })),
    compteurs: {
      totalEleves: eleves.length,
      affectes: affecteIds.size,
      buses: buses.length,
    },
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const action = str(body?.action, 30);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "bus");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  if (action === "create-bus") {
    const name = str(body?.name, 80);
    if (!name) return jsonError("Nom du bus requis", 400);
    const chauffeur = str(body?.chauffeur, 80) || null;
    const phone = str(body?.phone, 30) || null;
    const bus = await db.bus.create({ data: { organisationId: orgId, name, chauffeur, phone } });
    return jsonOk({ bus: { id: bus.id, name: bus.name } });
  }

  if (action === "assign") {
    const busId = str(body?.busId, 40);
    const eleveId = str(body?.eleveId, 40);
    const arret = str(body?.arret, 120) || null;
    if (!busId || !eleveId) return jsonError("busId et eleveId requis", 400);
    const [bus, eleve] = await Promise.all([
      db.bus.findFirst({ where: { id: busId, organisationId: orgId }, select: { id: true, name: true } }),
      db.eleve.findFirst({ where: { id: eleveId, organisationId: orgId }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    if (!bus) return jsonError("Bus introuvable dans cette école", 404);
    if (!eleve) return jsonError("Élève introuvable dans cette école", 404);
    const affectation = await db.affectationBus.upsert({
      where: { busId_eleveId: { busId, eleveId } },
      create: { busId, eleveId, arret },
      update: { arret },
    });
    return jsonOk({
      affectation: { id: affectation.id, arret: affectation.arret },
      bus: { id: bus.id, name: bus.name },
      eleve: { name: `${eleve.firstName} ${eleve.lastName}` },
    });
  }

  if (action === "unassign") {
    const affectationId = str(body?.affectationId, 40);
    if (!affectationId) return jsonError("affectationId requis", 400);
    const existing = await db.affectationBus.findFirst({
      where: { id: affectationId, bus: { organisationId: orgId } },
      select: { id: true },
    });
    if (!existing) return jsonError("Affectation introuvable dans cette école", 404);
    await db.affectationBus.delete({ where: { id: affectationId } });
    return jsonOk({ unassigned: true });
  }

  return jsonError("action invalide : create-bus, assign ou unassign", 400);
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : "";
  const id = str(body?.id, 40);
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const bus = await db.bus.findFirst({ where: { id, organisationId: orgId }, select: { id: true } });
  if (!bus) return jsonError("Bus introuvable dans cette école", 404);

  const name = str(body?.name, 80);
  const chauffeur = str(body?.chauffeur, 80) || null;
  const phone = str(body?.phone, 30) || null;
  await db.bus.update({
    where: { id },
    data: {
      ...(name ? { name } : {}),
      ...(typeof body?.chauffeur === "string" || body?.chauffeur === null ? { chauffeur } : {}),
      ...(typeof body?.phone === "string" || body?.phone === null ? { phone } : {}),
    },
  });
  return jsonOk({ id });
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

  const bus = await db.bus.findFirst({ where: { id, organisationId: orgId }, select: { id: true } });
  if (!bus) return jsonError("Bus introuvable dans cette école", 404);

  await db.affectationBus.deleteMany({ where: { busId: id } });
  await db.bus.delete({ where: { id } });
  return jsonOk({ deleted: true });
}
