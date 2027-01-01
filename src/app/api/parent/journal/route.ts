// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Journal de présence de MES enfants (Tuteur.userId = session).
// GET ?orgId?&periode=jour|semaine|mois|annee&date=YYYY-MM-DD?
// → pour chaque enfant : état du jour + historique de la période
// [{date, entreeAt, sortieAt, declareAbsence, motif}]
// Défaut (sans periode) : 30 derniers jours (rétro-compatibilité).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { libelleClasse, dakarDateStr, dayBounds, jourStateForEleves, statutDuJour, scheduleStateFor, type JourEleve } from "@/core/school";
import { bandeauFermeture, fermetureLe, libelleFermeture } from "@/core/cameleon";
import { parseOrgConfig } from "@/core/org";
import { MOTIFS_DECLARATION_LABELS } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

const JOURS_HISTORIQUE = 30;

function addDays(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}
function isoDayOfWeek(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Bornes de la période demandée (ancre = date Dakar du jour par défaut). */
function periodeBounds(periode: string, anchor: string): { du: string; au: string; max: number } {
  if (periode === "jour") return { du: anchor, au: anchor, max: 1 };
  if (periode === "semaine") {
    const monday = addDays(anchor, -(isoDayOfWeek(anchor) - 1));
    return { du: monday, au: addDays(monday, 6), max: 7 };
  }
  if (periode === "mois") {
    const last = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 0)).getUTCDate();
    return {
      du: `${anchor.slice(0, 4)}-${anchor.slice(5, 7)}-01`,
      au: `${anchor.slice(0, 4)}-${anchor.slice(5, 7)}-${String(last).padStart(2, "0")}`,
      max: 31,
    };
  }
  if (periode === "annee") {
    const y = anchor.slice(0, 4);
    return { du: `${y}-01-01`, au: `${y}-12-31`, max: 366 };
  }
  return { du: addDays(anchor, -(JOURS_HISTORIQUE - 1)), au: anchor, max: JOURS_HISTORIQUE };
}

/** Seuil d'âge minimal pour la sortie autonome (config école, défaut 15). */
function sortieAutonomeMinAge(config: string): number {
  try {
    const parsed = JSON.parse(config) as { sortieAutonomeMinAge?: unknown };
    const v = Number(parsed.sortieAutonomeMinAge);
    if (Number.isFinite(v) && v >= 1 && v <= 25) return Math.round(v);
  } catch {
    // config absente ou invalide → défaut
  }
  return 15;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const url = new URL(request.url);
  const orgIdFilter = url.searchParams.get("orgId");
  const today = dakarDateStr();
  const periode = url.searchParams.get("periode") ?? "";
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") ?? "") ? (url.searchParams.get("date") as string) : today;
  const { du, au, max } = periodeBounds(periode, anchor);

  const liens = await db.tuteur.findMany({
    where: { userId: user.id },
    include: {
      eleve: {
        include: {
          classe: { select: { name: true } },
          organisation: { select: { id: true, name: true, logo: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const enfants = liens
    .map((l) => l.eleve)
    .filter((e) => !orgIdFilter || e.organisationId === orgIdFilter);
  const childIds = [...new Set(enfants.map((e) => e.id))];

  if (childIds.length === 0) return jsonOk({ enfants: [] });
  // Module « Présence & scans » — le journal parental est issu des scans.
  const journalOrgId = orgIdFilter ?? enfants[0]?.organisationId;
  if (journalOrgId) {
    const moduleError = await requireModule(organisationOrgKey(journalOrgId), "presence");
    if (moduleError) return moduleError;
  }


  const [scans, absences, abosCantine, affectationsBus] = await Promise.all([
    db.scans.findMany({
      where: {
        sujetType: "ELEVE",
        sujetId: { in: childIds },
        direction: { in: ["ENTRY", "EXIT"] },
        result: "ACCEPTED",
        serverTime: { gte: dayBounds(du).start, lt: dayBounds(au).end },
      },
      select: { sujetId: true, direction: true, serverTime: true, organisationId: true },
      orderBy: { serverTime: "asc" },
    }),
    db.declarationAbsence.findMany({
      where: { eleveId: { in: childIds }, date: { gte: du, lte: au } },
      select: { eleveId: true, date: true, motif: true, statut: true, commentaire: true, audioUrl: true, vueAt: true, createdAt: true, declaredBy: { select: { name: true } } },
    }),
    // Inscriptions cantine / bus : pour n'afficher les interrupteurs
    // « Annuler la cantine / le bus » que pour les enfants inscrits.
    db.abonnementCantine.findMany({
      where: { eleveId: { in: childIds }, statut: "ACTIVE" },
      select: { eleveId: true },
    }),
    db.affectationBus.findMany({
      where: { eleveId: { in: childIds } },
      select: { eleveId: true },
    }),
  ]);
  const cantineInscrits = new Set(abosCantine.map((a) => a.eleveId));
  const busInscrits = new Set(affectationsBus.map((a) => a.eleveId));

  // Source de vérité : toute alerte OUVERTE dont l'absence est déclarée est
  // levée à la lecture (le parent ne doit JAMAIS voir une alerte rouge
  // contradictoire avec l'état « Absence déclarée » affiché à l'école).
  const declActives = absences.filter((a) => a.statut === "ACTIVE" && a.date === today);
  for (const a of declActives) {
    const alerte = await db.alerteNonArrive.findUnique({ where: { eleveId_date: { eleveId: a.eleveId, date: today } } });
    if (alerte && alerte.statut === "OUVERTE") {
      await db.alerteNonArrive.update({ where: { id: alerte.id }, data: { statut: "JUSTIFIEE", resolvedAt: new Date() } });
    }
  }

  // État du jour : jourStateForEleves est scopée par organisation (élèves répartis par école)
  const idsByOrg = new Map<string, string[]>();
  for (const e of enfants) {
    const list = idsByOrg.get(e.organisationId) ?? [];
    list.push(e.id);
    idsByOrg.set(e.organisationId, list);
  }
  const jourAujourdhui = new Map<string, JourEleve>();
  for (const [org, ids] of idsByOrg) {
    const part = await jourStateForEleves(org, ids, today);
    for (const [k, v] of part) jourAujourdhui.set(k, v);
  }

  // Motifs lisibles (source de vérité partagée) : remplace les codes par les libellés.
  for (const [, v] of jourAujourdhui) {
    if (v.motifAbsence) {
      v.motifAbsence = (MOTIFS_DECLARATION_LABELS as Record<string, string>)[v.motifAbsence] ?? v.motifAbsence;
    }
  }

  // Seuil de sortie autonome par école (config organisation).
  const orgConfigs = new Map<string, string>();
  for (const org of idsByOrg.keys()) {
    const o = await db.organisation.findUnique({ where: { id: org }, select: { config: true } });
    orgConfigs.set(org, o?.config ?? "{}");
  }

  // Historique : entrée/sortie par enfant et par jour
  type JourLigne = { entreeAt: Date | null; sortieAt: Date | null };
  const hist = new Map<string, JourLigne>();
  for (const s of scans) {
    const key = `${s.sujetId}|${s.serverTime.toISOString().slice(0, 10)}`;
    const line = hist.get(key) ?? { entreeAt: null, sortieAt: null };
    if (s.direction === "ENTRY") line.entreeAt = s.serverTime;
    else line.sortieAt = s.serverTime;
    hist.set(key, line);
  }
  const absenceByEleveDate = new Map(absences.filter((a) => a.statut === "ACTIVE").map((a) => [`${a.eleveId}|${a.date}`, a.motif]));
  const declarationFull = new Map(absences.filter((a) => a.statut === "ACTIVE").map((a) => [`${a.eleveId}|${a.date}`, a]));

  // Jours de fermeture du calendrier (vacances, fériés, fermetures) qui
  // chevauchent la période demandée : AUCUN élève n'est « absent » ces jours —
  // ils apparaissent gris « Vacances / École fermée » dans Semaine et Mois.
  const fermeturesPeriode = new Map<string, { type: string; label: string }>();
  const fermetureByOrg = new Map<string, { type: string; label: string } | null>();
  for (const org of idsByOrg.keys()) {
    const f = await fermetureLe(org, today);
    // Jour non ouvert selon l'emploi du temps de l'école (week-end…) : même
    // règle qu'une fermeture — aucun absent, gris partout.
    const orgRow = await db.organisation.findUnique({ where: { id: org }, select: { config: true } });
    const cfg = parseOrgConfig(orgRow?.config ?? "{}");
    const jourOuvertAujourdHui = scheduleStateFor({ orgConfig: cfg }).jourOuvert;
    fermetureByOrg.set(org, f ? { type: f.type, label: f.label } : !jourOuvertAujourdHui ? { type: "WEEKEND", label: "Week-end" } : null);
  }
  const orgIds = [...idsByOrg.keys()];
  const orgCfgCache = new Map<string, string>();
  for (const org of orgIds) {
    if (!orgCfgCache.has(org)) {
      const row = await db.organisation.findUnique({ where: { id: org }, select: { config: true } });
      orgCfgCache.set(org, row?.config ?? "{}");
    }
  }
  if (orgIds.length > 0) {
    const rows = await db.jourFermeture.findMany({
      where: { organisationId: { in: orgIds }, startDate: { lte: au }, endDate: { gte: du } },
      select: { organisationId: true, type: true, label: true, startDate: true, endDate: true },
    });
    for (const r of rows) {
      const s = new Date(`${r.startDate}T00:00:00.000Z`).getTime();
      const e2 = new Date(`${r.endDate}T00:00:00.000Z`).getTime();
      for (let t = s; t <= e2; t += 86_400_000) {
        const d = new Date(t).toISOString().slice(0, 10);
        if (d < du || d > au) continue;
        // Même normalisation que la bande du haut (libelleFermeture) :
        // « Vacances de Noël » partout — jamais « Vacance de Noel ».
        fermeturesPeriode.set(`${r.organisationId}|${d}`, { type: r.type, label: libelleFermeture(r.label) });
      }
    }
    // Week-ends / jours non ouverts sur la période (gris, jamais rouges « absent »).
    const periodStart = new Date(`${du}T00:00:00.000Z`).getTime();
    const periodEnd = new Date(`${au}T00:00:00.000Z`).getTime();
    for (let t = periodStart; t <= periodEnd && t - periodStart <= 380 * 86_400_000; t += 86_400_000) {
      const d = new Date(t).toISOString().slice(0, 10);
      for (const org of orgIds) {
        if (fermeturesPeriode.has(`${org}|${d}`)) continue;
        const cfg = parseOrgConfig(orgCfgCache.get(org) ?? "{}");
        if (!scheduleStateFor({ orgConfig: cfg, now: new Date(t) }).jourOuvert) {
          fermeturesPeriode.set(`${org}|${d}`, { type: "WEEKEND", label: "Week-end" });
        }
      }
    }
  }

  const enfantsDto = enfants.map((e) => {
    const jToday = jourAujourdhui.get(e.id) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motifAbsence: null };
    const jours: { date: string; entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; motif: string | null; ferme: boolean; fermetureLabel: string | null }[] = [];
    for (const [key, line] of hist) {
      const parts = key.split("|");
      const eleveId = parts[0];
      const date = parts[1];
      if (eleveId !== e.id || !date) continue;
      const ferme = fermeturesPeriode.get(`${e.organisationId}|${date}`) ?? null;
      const hasAbsence = !ferme && absenceByEleveDate.has(`${e.id}|${date}`);
      jours.push({
        date,
        entreeAt: line.entreeAt?.toISOString() ?? null,
        sortieAt: line.sortieAt?.toISOString() ?? null,
        declareAbsence: hasAbsence,
        motif: hasAbsence ? (absenceByEleveDate.get(`${e.id}|${date}`) ?? null) : null,
        ferme: Boolean(ferme),
        fermetureLabel: ferme?.label ?? null,
      });
    }
    // Jours d'absence déclarée sans aucun scan
    for (const a of absences) {
      if (a.eleveId !== e.id) continue;
      if (!jours.some((j) => j.date === a.date)) {
        jours.push({ date: a.date, entreeAt: null, sortieAt: null, declareAbsence: true, motif: a.motif, ferme: false, fermetureLabel: null });
      }
    }
    // Jours de fermeture du calendrier sur la période : gris, jamais rouge
    // « absent » (même sans aucun scan — ex : vacances de Noël).
    for (const [key, f] of fermeturesPeriode) {
      const [org, date] = key.split("|");
      if (org !== e.organisationId || !date) continue;
      const row = jours.find((j) => j.date === date);
      if (row) {
        row.ferme = true;
        row.fermetureLabel = f.label;
        row.declareAbsence = false;
      } else {
        jours.push({ date, entreeAt: null, sortieAt: null, declareAbsence: false, motif: null, ferme: true, fermetureLabel: f.label });
      }
    }
    // Ordre chronologique croissant : la semaine se lit du lundi au dimanche,
    // le mois du 1er au dernier jour (haut → bas).
    jours.sort((a, b) => (a.date < b.date ? -1 : 1));

    const declToday = declarationFull.get(`${e.id}|${today}`);
    const fermetureAujourdhui = fermetureByOrg.get(e.organisationId) ?? null;
    // Sortie autonome : visible côté parent UNIQUEMENT si l'élève a l'âge /
    // le niveau requis par le seuil défini par l'école (défaut : 15 ans).
    const seuil = sortieAutonomeMinAge(orgConfigs.get(e.organisationId) ?? "{}");
    let age: number | null = null;
    if (e.birthDate) {
      const b = new Date(e.birthDate);
      if (!Number.isNaN(b.getTime())) {
        age = Math.floor((Date.now() - b.getTime()) / (365.25 * 86_400_000));
      }
    }
    return {
      eleveId: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      sexe: e.sexe,
      photoUrl: e.photoUrl,
      classeName: libelleClasse(e.classe.name),
      organisationId: e.organisationId,
      organisationName: e.organisation.name,
      sortieAutonome: e.sortieAutonome,
      sortieAutonomeEligible: age !== null ? age >= seuil : false,
      sortieAutonomeSeuil: seuil,
      cantineInscrit: cantineInscrits.has(e.id),
      busInscrit: busInscrits.has(e.id),
      urgenceActive: e.urgenceActive,
      urgenceSource: e.urgenceSource,
      today: {
        // École fermée ce jour (vacances, férié, fermeture) : statut FERME —
        // jamais « absent » ni « pas encore arrivé » un jour de fermeture.
        statut: fermetureAujourdhui ? "FERME" : statutDuJour(jToday),
        fermetureType: fermetureAujourdhui?.type ?? null,
        fermetureLabel: fermetureAujourdhui?.label ?? null,
        entreeAt: jToday.entreeAt?.toISOString() ?? null,
        sortieAt: jToday.sortieAt?.toISOString() ?? null,
        declareAbsence: fermetureAujourdhui ? false : jToday.declareAbsence,
        motifAbsence: fermetureAujourdhui ? null : jToday.motifAbsence,
        // Un seul état cohérent pour la carte : déclaration avec heure + accusé.
        declaration: declToday
          ? {
              createdAt: declToday.createdAt.toISOString(),
              vueAt: declToday.vueAt?.toISOString() ?? null,
              commentaire: declToday.commentaire,
              audioUrl: declToday.audioUrl,
              declaredByName: declToday.declaredBy?.name ?? null,
            }
          : null,
      },
      jours: jours.slice(0, max),
    };
  });

  const bandeau = journalOrgId ? await bandeauFermeture(journalOrgId) : null;
  return jsonOk({ periode: { du, au, libelle: periode || "30j" }, bandeau, enfants: enfantsDto });
}
