// ─────────────────────────────────────────────────────────────
// SCHOOL — Dashboard temps réel par classe (DIRECTEUR | ENSEIGNANT).
// GET ?orgId → classes + élèves (statut détaillé du jour — règle 15 :
// PRESENT | RETARD (+ minutes) | ABSENT | JUSTIFIEE | SORTI), compteurs
// (règle 11 : élèves, présents, en retard, absents, sortis, alertes),
// intégrité de la chaîne de hash du journal unifié.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { parseOrgConfig, requireMembre } from "@/core/org";
import { runSweep } from "@/lib/sweep";
import { verifyScanChain } from "@/core/scan-journal";
import {
  dakarDateStr,
  jourStateForEleves,
  statutJourDetaille,
  motifNonArriveLabel,
  type StatutJour,
} from "@/core/school";
import { bandeauFermeture } from "@/core/cameleon";

type EleveDashboardDto = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  /** Statut compatible écran historique : ABSENT | PRESENT | RETARD | SORTI. */
  statut: "ABSENT" | "PRESENT" | "RETARD" | "SORTI";
  /** Statut détaillé (règle 13) : JUSTIFIEE distingue l'absence déclarée. */
  statutDetail: StatutJour;
  retardMin: number;
  heureEntree: string | null;
  heureSortie: string | null;
  entreeAt: string | null;
  sortieAt: string | null;
  declareAbsence: boolean;
  motifAbsence: string | null;
  /** Source de vérité : « déclarée par sa mère à 06:12 » — un seul état. */
  declarationInfo: string | null;
  declarationVue: boolean;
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

  const [org, classes, eleves, integrity, alertesJour, declarationsJour, bandeau] = await Promise.all([
    db.organisation.findUnique({ where: { id: orgId }, select: { config: true } }),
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
    // Règle 16 — compteur « Alertes non-arrivée » du jour (tous statuts).
    db.alerteNonArrive.findMany({ where: { organisationId: orgId, date: today }, select: { statut: true } }),
    // Source de vérité absence : déclarations du jour (parent déclarant + heure).
    db.declarationAbsence.findMany({
      where: { eleve: { organisationId: orgId }, date: today, statut: "ACTIVE" },
      select: { eleveId: true, motif: true, vueAt: true, createdAt: true, declaredBy: { select: { name: true } } },
    }),
    bandeauFermeture(orgId),
  ]);

  const cfg = parseOrgConfig(org?.config ?? "{}");
  const declarationByEleve = new Map<string, { motif: string | null; vueAt: Date | null; createdAt: Date; declaredByName: string | null }>();
  for (const d of declarationsJour) {
    if (!declarationByEleve.has(d.eleveId)) {
      declarationByEleve.set(d.eleveId, {
        motif: d.motif,
        vueAt: d.vueAt,
        createdAt: d.createdAt,
        declaredByName: d.declaredBy?.name ?? null,
      });
    }
  }
  const heureFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const jour = await jourStateForEleves(
    orgId,
    eleves.map((e) => e.id),
    today
  );

  const compteurs = {
    total: eleves.length,
    presents: 0,
    enRetard: 0,
    absents: 0,
    justifies: 0,
    sortis: 0,
    alertes: alertesJour.length,
  };
  const dtoById = new Map<string, EleveDashboardDto>();
  for (const e of eleves) {
    const j = jour.get(e.id);
    const detail = statutJourDetaille(j, cfg);
    // Compat écran historique : RETARD est un statut à part ; JUSTIFIEE reste ABSENT.
    const statut: EleveDashboardDto["statut"] =
      detail.statut === "JUSTIFIEE" ? "ABSENT" : detail.statut;
    if (statut === "PRESENT") compteurs.presents++;
    else if (statut === "RETARD") compteurs.enRetard++;
    else if (statut === "SORTI") compteurs.sortis++;
    else {
      compteurs.absents++;
      if (detail.statut === "JUSTIFIEE") compteurs.justifies++;
    }
    dtoById.set(e.id, {
      id: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      photoUrl: e.photoUrl,
      statut,
      statutDetail: detail.statut,
      retardMin: detail.retardMin,
      heureEntree: detail.heureEntree,
      heureSortie: detail.heureSortie,
      entreeAt: j?.entreeAt?.toISOString() ?? null,
      sortieAt: j?.sortieAt?.toISOString() ?? null,
      declareAbsence: j?.declareAbsence ?? false,
      motifAbsence: j?.motifAbsence ?? null,
      declarationInfo: (() => {
        const d = declarationByEleve.get(e.id);
        if (!d) return null;
        const parent = d.declaredByName ?? "un parent";
        const motifLabel = motifNonArriveLabel(d.motif) || "motif précisé";
        return `Déclarée par ${parent} à ${heureFmt.format(d.createdAt)} — motif : ${motifLabel}`;
      })(),
      declarationVue: declarationByEleve.get(e.id)?.vueAt !== undefined && declarationByEleve.get(e.id)?.vueAt !== null,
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

  return jsonOk({ date: today, classes: classesDto, compteurs, integrity, bandeau: bandeau, ferme: bandeau?.quand === "AUJOURDHUI" ? bandeau : null });
}
