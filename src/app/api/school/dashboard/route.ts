// ─────────────────────────────────────────────────────────────
// SCHOOL — Dashboard temps réel par classe (DIRECTEUR | ENSEIGNANT).
// GET ?orgId → classes + élèves (statut ABSENT|PRESENT|SORTI du jour),
// compteurs, intégrité de la chaîne de hash du journal unifié.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { runSweep } from "@/lib/sweep";
import { verifyScanChain } from "@/core/scan-journal";
import { dakarDateStr, jourStateForEleves, statutDuJour } from "@/core/school";

type EleveDashboardDto = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  statut: "ABSENT" | "PRESENT" | "SORTI";
  entreeAt: string | null;
  sortieAt: string | null;
  declareAbsence: boolean;
};

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;

  const today = dakarDateStr();
  // Détection automatique des absences : le planificateur « lazy » tourne sur
  // les chargements clés — une école sans résidence (Smart Cité) doit aussi
  // déclencher l'alerte « élève non arrivé » (throttlé 1 exécution/minute).
  await runSweep().catch(() => undefined);

  const [classes, eleves, integrity] = await Promise.all([
    db.unite.findMany({
      where: { organisationId: orgId, type: "CLASSE", active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.eleve.findMany({
      where: { organisationId: orgId, statut: "ACTIF" },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, photoUrl: true, classeId: true },
    }),
    verifyScanChain(orgId),
  ]);

  const jour = await jourStateForEleves(
    orgId,
    eleves.map((e) => e.id),
    today
  );

  const compteurs = { total: eleves.length, presents: 0, absents: 0, sortis: 0 };
  const dtoById = new Map<string, EleveDashboardDto>();
  for (const e of eleves) {
    const j = jour.get(e.id);
    const statut = j ? statutDuJour(j) : "ABSENT";
    if (statut === "PRESENT") compteurs.presents++;
    else if (statut === "SORTI") compteurs.sortis++;
    else compteurs.absents++;
    dtoById.set(e.id, {
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      photoUrl: e.photoUrl,
      statut,
      entreeAt: j?.entreeAt?.toISOString() ?? null,
      sortieAt: j?.sortieAt?.toISOString() ?? null,
      declareAbsence: j?.declareAbsence ?? false,
    });
  }

  const classesDto = classes.map((c) => ({
    classeId: c.id,
    classeName: c.name,
    eleves: eleves
      .filter((e) => e.classeId === c.id)
      .map((e) => dtoById.get(e.id))
      .filter((d): d is EleveDashboardDto => Boolean(d)),
  }));

  return jsonOk({ date: today, classes: classesDto, compteurs, integrity });
}
