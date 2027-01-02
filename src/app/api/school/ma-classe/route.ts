// ─────────────────────────────────────────────────────────────
// SCHOOL — Espace enseignant : SA classe uniquement (lecture).
// GET ?orgId → classe rattachée à l'enseignant + élèves + état du jour.
// Aucune donnée des autres classes : le filtrage se fait côté serveur.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { runSweep } from "@/lib/sweep";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { dakarDateStr, jourStateForEleves, statutJourDetaille, statutJourLabel } from "@/core/school";
import { parseOrgConfig } from "@/core/org";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  // Planificateur (rappel « confirmez le départ » des sorties…) — throttlé 1/min.
  if (!orgId) return jsonError("orgId requis", 400);
  void runSweep().catch(() => undefined);
  const { error: err } = await requireMembre(orgId, user.id, ["ENSEIGNANT"], user.role);
  if (err) return err;

  const membership = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
    select: { meta: true },
  });
  let classeId: string | null = null;
  try {
    classeId = (JSON.parse(membership?.meta || "{}") as { classeId?: string }).classeId ?? null;
  } catch {}
  if (!classeId) return jsonOk({ classe: null, eleves: [], message: "Aucune classe rattachée à votre compte — contactez le directeur." });

  const classe = await db.unite.findUnique({ where: { id: classeId }, select: { id: true, name: true } });
  if (!classe) return jsonOk({ classe: null, eleves: [], message: "Classe introuvable — contactez le directeur." });

  const eleves = await db.eleve.findMany({
    where: { organisationId: orgId, classeId, statut: "ACTIF" },
    select: { id: true, firstName: true, lastName: true, sexe: true, photoUrl: true, carteCode: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { config: true } });
  const cfg = parseOrgConfig(org?.config ?? "{}");
  const today = dakarDateStr();
  const jour = await jourStateForEleves(orgId, eleves.map((e) => e.id), today);

  return jsonOk({
    classe: { id: classe.id, name: classe.name },
    date: today,
    eleves: eleves.map((e) => {
      const j = jour.get(e.id);
      const detail = statutJourDetaille(j, cfg);
      return {
        id: e.id,
        firstName: e.firstName,
        lastName: e.lastName,
        sexe: e.sexe,
        photoUrl: e.photoUrl,
        carteCode: e.carteCode,
        statut: detail.statut,
        statutLabel: statutJourLabel(detail),
        heureEntree: detail.heureEntree,
        heureSortie: detail.heureSortie,
      };
    }),
  });
}
