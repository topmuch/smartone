// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Journal de présence de MES enfants (Tuteur.userId = session).
// GET ?orgId?&periode=jour|semaine|mois|annee&date=YYYY-MM-DD?
// → pour chaque enfant : état du jour + historique de la période
// [{date, entreeAt, sortieAt, declareAbsence, motif}]
// Défaut (sans periode) : 30 derniers jours (rétro-compatibilité).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { dakarDateStr, dayBounds, jourStateForEleves, statutDuJour, type JourEleve } from "@/core/school";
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


  const [scans, absences] = await Promise.all([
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
      select: { eleveId: true, date: true, motif: true },
    }),
  ]);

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
  const absenceByEleveDate = new Map(absences.map((a) => [`${a.eleveId}|${a.date}`, a.motif]));

  const enfantsDto = enfants.map((e) => {
    const jToday = jourAujourdhui.get(e.id) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motifAbsence: null };
    const jours: { date: string; entreeAt: string | null; sortieAt: string | null; declareAbsence: boolean; motif: string | null }[] = [];
    for (const [key, line] of hist) {
      const parts = key.split("|");
      const eleveId = parts[0];
      const date = parts[1];
      if (eleveId !== e.id || !date) continue;
      const hasAbsence = absenceByEleveDate.has(`${e.id}|${date}`);
      jours.push({
        date,
        entreeAt: line.entreeAt?.toISOString() ?? null,
        sortieAt: line.sortieAt?.toISOString() ?? null,
        declareAbsence: hasAbsence,
        motif: hasAbsence ? (absenceByEleveDate.get(`${e.id}|${date}`) ?? null) : null,
      });
    }
    // Jours d'absence déclarée sans aucun scan
    for (const a of absences) {
      if (a.eleveId !== e.id) continue;
      if (!jours.some((j) => j.date === a.date)) {
        jours.push({ date: a.date, entreeAt: null, sortieAt: null, declareAbsence: true, motif: a.motif });
      }
    }
    jours.sort((a, b) => (a.date < b.date ? 1 : -1));

    return {
      eleveId: e.id,
      firstName: e.firstName,
      lastName: e.lastName,
      photoUrl: e.photoUrl,
      classeName: e.classe.name,
      organisationId: e.organisationId,
      organisationName: e.organisation.name,
      sortieAutonome: e.sortieAutonome,
      today: {
        statut: statutDuJour(jToday),
        entreeAt: jToday.entreeAt?.toISOString() ?? null,
        sortieAt: jToday.sortieAt?.toISOString() ?? null,
        declareAbsence: jToday.declareAbsence,
        motifAbsence: jToday.motifAbsence,
      },
      jours: jours.slice(0, max),
    };
  });

  return jsonOk({ periode: { du, au, libelle: periode || "30j" }, enfants: enfantsDto });
}
