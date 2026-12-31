// ─────────────────────────────────────────────────────────────
// SCHOOL — Rapports de présence PDF de l'école (DIRECTEUR).
// GET ?orgId&periode=jour|semaine|mois|annee&date=YYYY-MM-DD&classeId?
// Chaque rapport présente : listes des élèves présents et absents (EN ROUGE),
// heures d'arrivée et de sortie, statistiques de présence par classe.
// Le rapport annuel agrège par élève (jours présents / absents / taux).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { verifyScanChain } from "@/core/scan-journal";
import { buildPdf, type PdfLine } from "@/lib/pdf";
import { dakarDateStr, dayBounds, formatHHhMM } from "@/core/school";

const PERIODES = {
  jour: { label: "Journalier", article: "Rapport journalier" },
  semaine: { label: "Hebdomadaire", article: "Rapport hebdomadaire" },
  mois: { label: "Mensuel", article: "Rapport mensuel" },
  annee: { label: "Annuel", article: "Rapport annuel" },
} as const;
type Periode = keyof typeof PERIODES;

const ROUGE: [number, number, number] = [0.74, 0.07, 0.07];

function addDays(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}
function isoDayOfWeek(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay(); // 0=dim..6=sam
  return d === 0 ? 7 : d;
}
function periodeBounds(periode: Periode, anchor: string): { du: string; au: string } {
  if (periode === "jour") return { du: anchor, au: anchor };
  if (periode === "semaine") {
    const monday = addDays(anchor, -(isoDayOfWeek(anchor) - 1));
    return { du: monday, au: addDays(monday, 6) };
  }
  if (periode === "mois") {
    const y = Number(anchor.slice(0, 4));
    const m = Number(anchor.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { du: `${anchor.slice(0, 4)}-${anchor.slice(5, 7)}-01`, au: `${anchor.slice(0, 4)}-${anchor.slice(5, 7)}-${String(last).padStart(2, "0")}` };
  }
  const y = anchor.slice(0, 4);
  return { du: `${y}-01-01`, au: `${y}-12-31` };
}

type JourAgrege = { entreeAt: Date | null; sortieAt: Date | null; declareAbsence: boolean; motif: string | null };

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  const periodeParam = (params.get("periode") ?? "jour") as Periode;
  const periode = PERIODES[periodeParam] ? periodeParam : "jour";
  const classeId = params.get("classeId");
  const today = dakarDateStr();
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? (params.get("date") as string) : today;
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const org = await db.organisation.findUnique({ where: { id: orgId } });
  if (!org || org.type !== "SCHOOL") return jsonError("École introuvable", 404);

  const { du, au } = periodeBounds(periode, anchor);

  const eleves = await db.eleve.findMany({
    where: { organisationId: orgId, statut: "ACTIF", ...(classeId ? { classeId } : {}) },
    include: { classe: { select: { name: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  if (eleves.length === 0) return jsonError("Aucun élève actif pour ce rapport", 400);
  const eleveIds = eleves.map((e) => e.id);

  const [scans, declarations, integrity] = await Promise.all([
    db.scans.findMany({
      where: {
        organisationId: orgId,
        sujetType: "ELEVE",
        sujetId: { in: eleveIds },
        direction: { in: ["ENTRY", "EXIT"] },
        result: "ACCEPTED",
        serverTime: { gte: dayBounds(du).start, lt: dayBounds(au).end },
      },
      select: { sujetId: true, direction: true, serverTime: true },
      orderBy: { serverTime: "asc" },
    }),
    db.declarationAbsence.findMany({
      where: { eleveId: { in: eleveIds }, date: { gte: du, lte: au } },
      select: { eleveId: true, date: true, motif: true },
    }),
    verifyScanChain(orgId),
  ]);

  // ── Agrégation : date → eleveId → {entree, sortie, absence déclarée} ──
  const parJour = new Map<string, Map<string, JourAgrege>>();
  const listeJours: string[] = [];
  for (let d = du; d <= au; d = addDays(d, 1)) listeJours.push(d);
  const getJour = (date: string) => {
    let m = parJour.get(date);
    if (!m) {
      m = new Map();
      parJour.set(date, m);
    }
    return m;
  };
  for (const s of scans) {
    const date = s.serverTime.toISOString().slice(0, 10);
    if (date < du || date > au) continue;
    const etat = getJour(date).get(s.sujetId) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motif: null };
    if (s.direction === "ENTRY") etat.entreeAt = s.serverTime;
    else etat.sortieAt = s.serverTime;
    getJour(date).set(s.sujetId, etat);
  }
  for (const a of declarations) {
    const etat = getJour(a.date).get(a.eleveId) ?? { entreeAt: null, sortieAt: null, declareAbsence: false, motif: null };
    etat.declareAbsence = true;
    etat.motif = a.motif;
    getJour(a.date).set(a.eleveId, etat);
  }
  // Jours réellement suivis (au moins un scan ou une absence déclarée)
  const joursSuivis = listeJours.filter((d) => (parJour.get(d)?.size ?? 0) > 0);

  const statutOf = (j: JourAgrege | undefined): "PRESENT" | "SORTI" | "ABSENT" | "ABSENT_DECLARE" => {
    if (!j) return "ABSENT";
    if (j.entreeAt && (!j.sortieAt || j.sortieAt < j.entreeAt)) return "PRESENT";
    if (j.entreeAt && j.sortieAt && j.sortieAt >= j.entreeAt) return "SORTI";
    return j.declareAbsence ? "ABSENT_DECLARE" : "ABSENT";
  };
  const STATUT_LABEL: Record<string, string> = {
    PRESENT: "Présent",
    SORTI: "Sorti",
    ABSENT: "ABSENT",
    ABSENT_DECLARE: "Absent (déclaré)",
  };

  // ── Compteurs globaux, par classe, par élève ──
  let totalJoursEleve = 0;
  let totalPresences = 0;
  let totalAbsences = 0;
  const parClasse = new Map<string, { effectif: number; joursEleve: number; presences: number; absences: number }>();
  for (const e of eleves) {
    const c = parClasse.get(e.classe.name) ?? { effectif: 0, joursEleve: 0, presences: 0, absences: 0 };
    c.effectif++;
    parClasse.set(e.classe.name, c);
  }
  const parEleveCompte = new Map<string, { presents: number; absents: number }>();
  for (const e of eleves) parEleveCompte.set(e.id, { presents: 0, absents: 0 });
  for (const date of joursSuivis) {
    const jour = parJour.get(date);
    if (!jour) continue;
    for (const e of eleves) {
      const statut = statutOf(jour.get(e.id));
      totalJoursEleve++;
      const c = parClasse.get(e.classe.name);
      if (c) {
        c.joursEleve++;
        if (statut === "PRESENT" || statut === "SORTI") {
          c.presences++;
          totalPresences++;
        } else {
          c.absences++;
          totalAbsences++;
        }
      }
      const p = parEleveCompte.get(e.id);
      if (p) {
        if (statut === "PRESENT" || statut === "SORTI") p.presents++;
        else p.absents++;
      }
    }
  }

  const taux = totalJoursEleve > 0 ? Math.round((totalPresences / totalJoursEleve) * 100) : 0;
  const classesIncluses = [...parClasse.keys()].sort((a, b) => a.localeCompare(b, "fr"));

  const content: PdfLine[] = [
    { type: "title", text: `Smart School — ${PERIODES[periode].article} de présence` },
    { type: "subtitle", text: org.name },
    { type: "rule" },
    { type: "kv", label: "Période", value: periode === "jour" ? du : `${du} au ${au}` },
    { type: "kv", label: "Classes", value: classeId ? (eleves[0]?.classe.name ?? "—") : classesIncluses.join(", ") },
    { type: "kv", label: "Effectif suivi", value: `${eleves.length} élève(s) actif(s)` },
    { type: "kv", label: "Jours de présence suivis", value: String(joursSuivis.length) },
    { type: "space", h: 4 },
    { type: "text", text: "Synthèse de la période", bold: true, size: 12 },
    {
      type: "table",
      headers: ["Jours-élève", "Présences", "Absences", "Taux de présence"],
      widths: [110, 110, 110, 130],
      rows: [[String(totalJoursEleve), String(totalPresences), String(totalAbsences), `${taux} %`]],
    },
    { type: "space", h: 8 },
    { type: "text", text: "Statistiques de présence par classe", bold: true, size: 12 },
    {
      type: "table",
      headers: ["Classe", "Effectif", "Jours-élève", "Présences", "Absences", "Taux"],
      widths: [120, 70, 90, 90, 80, 60],
      rows: classesIncluses.map((name) => {
        const c = parClasse.get(name);
        const t = c && c.joursEleve > 0 ? Math.round((c.presences / c.joursEleve) * 100) : 0;
        return [name, String(c?.effectif ?? 0), String(c?.joursEleve ?? 0), String(c?.presences ?? 0), String(c?.absences ?? 0), `${t} %`];
      }),
    },
    { type: "space", h: 10 },
  ];

  // ── Détail : par jour (jour/semaine/mois) ou par élève (année) ──
  if (periode === "annee") {
    content.push({ type: "text", text: "Détail par élève (jours présents / absents sur l'année)", bold: true, size: 12 });
    const rows: string[][] = [];
    const rowColors: ([number, number, number] | null)[] = [];
    for (const e of eleves) {
      const p = parEleveCompte.get(e.id) ?? { presents: 0, absents: 0 };
      const t = p.presents + p.absents > 0 ? Math.round((p.presents / (p.presents + p.absents)) * 100) : 0;
      rows.push([`${e.firstName} ${e.lastName}`, e.classe.name, String(p.presents), String(p.absents), `${t} %`]);
      rowColors.push(p.absents > 0 ? ROUGE : null);
    }
    content.push({
      type: "table",
      headers: ["Élève", "Classe", "Jours présents", "Jours absents", "Taux"],
      widths: [150, 110, 90, 90, 60],
      rows,
      rowColors,
    });
  } else {
    for (const date of joursSuivis) {
      const jour = parJour.get(date);
      if (!jour) continue;
      content.push({ type: "text", text: `Journée du ${date}`, bold: true, size: 12 });
      const rows: string[][] = [];
      const rowColors: ([number, number, number] | null)[] = [];
      for (const e of eleves) {
        const j = jour.get(e.id);
        const statut = statutOf(j);
        const absent = statut === "ABSENT" || statut === "ABSENT_DECLARE";
        rows.push([
          `${e.firstName} ${e.lastName}`,
          e.classe.name,
          j?.entreeAt ? formatHHhMM(j.entreeAt) : "—",
          j?.sortieAt && j.entreeAt && j.sortieAt >= j.entreeAt ? formatHHhMM(j.sortieAt) : "—",
          STATUT_LABEL[statut] ?? statut,
        ]);
        rowColors.push(absent ? ROUGE : null);
      }
      content.push({
        type: "table",
        headers: ["Élève", "Classe", "Arrivée", "Sortie", "Statut"],
        widths: [150, 100, 70, 70, 110],
        rows,
        rowColors,
      });
      content.push({ type: "space", h: 8 });
    }
  }

  content.push({
    type: "text",
    text: integrity.intact
      ? `Journal horodaté serveur, chaîne d'intégrité vérifiée (${integrity.total} lignes scellées). Les élèves absents apparaissent en rouge.`
      : "Journal horodaté serveur — ATTENTION : chaîne d'intégrité NON vérifiée. Les élèves absents apparaissent en rouge.",
    bold: !integrity.intact,
    size: 9,
  });

  const pdf = buildPdf(content, `${org.name} — ${PERIODES[periode].article} — généré le ${today} par SmartOne`);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="rapport-${periode}-${org.name.replace(/[^\w-]+/g, "_")}-${du}_${au}.pdf"`,
    },
  });
}
