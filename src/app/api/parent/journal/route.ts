// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Journal de présence de MES enfants (Tuteur.userId = session).
// GET ?orgId? → pour chaque enfant : état du jour + 30 derniers jours
// [{date, entreeAt, sortieAt, declareAbsence, motif}]
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { dakarDateStr, dayBounds, jourStateForEleves, statutDuJour, type JourEleve } from "@/core/school";

const JOURS_HISTORIQUE = 30;

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgIdFilter = new URL(request.url).searchParams.get("orgId");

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

  const today = dakarDateStr();
  const fromDate = new Date(new Date(`${today}T00:00:00.000Z`).getTime() - (JOURS_HISTORIQUE - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const [scans, absences] = await Promise.all([
    db.scans.findMany({
      where: {
        sujetType: "ELEVE",
        sujetId: { in: childIds },
        direction: { in: ["ENTRY", "EXIT"] },
        result: "ACCEPTED",
        serverTime: { gte: dayBounds(fromDate).start, lt: dayBounds(today).end },
      },
      select: { sujetId: true, direction: true, serverTime: true, organisationId: true },
      orderBy: { serverTime: "asc" },
    }),
    db.declarationAbsence.findMany({
      where: { eleveId: { in: childIds }, date: { gte: fromDate, lte: today } },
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
      today: {
        statut: statutDuJour(jToday),
        entreeAt: jToday.entreeAt?.toISOString() ?? null,
        sortieAt: jToday.sortieAt?.toISOString() ?? null,
        declareAbsence: jToday.declareAbsence,
        motifAbsence: jToday.motifAbsence,
      },
      jours: jours.slice(0, JOURS_HISTORIQUE),
    };
  });

  return jsonOk({ enfants: enfantsDto });
}
