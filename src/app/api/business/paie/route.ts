// ─────────────────────────────────────────────────────────────
// Smart Business — Paie mensuelle calculée au réel
// GET  ?orgId&mois?  : périodes (ou une période + lignes) — PATRON
// POST ?orgId { mois } : génère/recalcule la période depuis les scans
//        ACCEPTED du mois + fiches PDF par employé + récap PDF — PATRON
// Règles : joursTravailles (jours avec ≥ 1 ENTRY), retardMinutes (somme
// deviceMeta), heuresSupMinutes (EXIT au-delà de endHour de l'affectation),
// absences (jours d'affectation sans ENTRY, hors jours futurs du mois en cours),
// montantBase = salaireBase − salaireBase÷26×absences, montantSup = sup/60×taux.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { buildPdf, formatFcfa, type PdfLine } from "@/lib/pdf";
import { jourIso, LABELS_INDISPONIBILITE, parseDeviceMeta } from "@/core/business";
import { formatNomPropre } from "@/lib/utils";
import { requireModule, organisationOrgKey } from "@/core/modules";

const MOIS_RE = /^\d{4}-\d{2}$/;

function bornesDuMois(mois: string): { debut: Date; fin: Date; jours: string[] } {
  const [y, m] = mois.split("-").map(Number);
  const year = y ?? 1970;
  const month = m ?? 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const debut = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
  const fin = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0)); // exclusive
  const jours: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    jours.push(`${mois}-${String(d).padStart(2, "0")}`);
  }
  return { debut, fin, jours };
}

function pdfDataUrl(buffer: Buffer): string {
  return `data:application/pdf;base64,${buffer.toString("base64")}`;
}

function minutesEnHeures(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h${String(m).padStart(2, "0")}`;
}

/** GET ?orgId — sans mois : toutes les périodes ; avec mois : période + lignes. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "paie");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON"], user.role);
  if (err) return err;

  const mois = params.get("mois");
  if (!mois) {
    const periodes = await db.periodePaie.findMany({
      where: { organisationId: orgId },
      orderBy: { mois: "desc" },
      include: { lignes: true },
    });
    return jsonOk({
      periodes: periodes.map((p) => ({
        id: p.id,
        mois: p.mois,
        statut: p.statut,
        createdAt: p.createdAt.toISOString(),
        employes: p.lignes.length,
        total: p.lignes.reduce((sum, l) => sum + l.montantTotal, 0),
      })),
    });
  }

  if (!MOIS_RE.test(mois)) return jsonError("Format du mois invalide (YYYY-MM attendu)", 400);
  const periode = await db.periodePaie.findUnique({
    where: { organisationId_mois: { organisationId: orgId, mois } },
    include: {
      lignes: { include: { employe: { include: { user: { select: { name: true } } } } } },
    },
  });
  if (!periode) return jsonOk({ periode: null, lignes: [] });
  return jsonOk({
    periode: { id: periode.id, mois: periode.mois, statut: periode.statut, createdAt: periode.createdAt.toISOString() },
    lignes: periode.lignes
      .map((l) => ({
        employeId: l.employeId,
        name: formatNomPropre(l.employe.user.name),
        poste: l.employe.poste,
        joursTravailles: l.joursTravailles,
        joursAutorises: l.joursAutorises,
        retardMinutes: l.retardMinutes,
        heuresSupMinutes: l.heuresSupMinutes,
        absences: l.absences,
        montantBase: l.montantBase,
        montantSup: l.montantSup,
        montantTotal: l.montantTotal,
        pdfUrl: l.pdfUrl,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr")),
  });
}

/** POST ?orgId { mois: "YYYY-MM" } — calcule (ou recalcule) la période de paie. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "paie");
  if (moduleError) return moduleError;
  const { error: err, membre } = await requireMembre(orgId, user.id, ["PATRON"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  const mois = typeof body?.mois === "string" ? body.mois.trim() : "";
  if (!MOIS_RE.test(mois)) return jsonError("Format du mois invalide (YYYY-MM attendu)", 400);

  const organisation = membre.organisation;
  const { debut, fin, jours } = bornesDuMois(mois);
  const moisCourant = jourIso().slice(0, 7);
  const aujourdhui = jourIso();

  const periode = await db.periodePaie.upsert({
    where: { organisationId_mois: { organisationId: orgId, mois } },
    create: { organisationId: orgId, mois },
    update: {},
  });

  const employes = await db.employe.findMany({
    where: { organisationId: orgId, active: true },
    include: {
      user: { select: { name: true } },
      affectations: { include: { unite: { select: { name: true } } } },
    },
  });

  const scans = await db.scans.findMany({
    where: {
      organisationId: orgId,
      sujetType: "EMPLOYE",
      result: "ACCEPTED",
      direction: { in: ["ENTRY", "EXIT"] },
      serverTime: { gte: debut, lt: fin },
    },
    orderBy: { serverTime: "asc" },
    select: { sujetId: true, uniteId: true, direction: true, serverTime: true, deviceMeta: true },
  });

  // Jours autorisés du mois (Permission / Congé / Maladie / Férié) : ce jour-là
  // l'employé n'est JAMAIS compté absent — aucune retenue sur le salaire.
  const indisponibilites = await db.indisponibiliteEmploye.findMany({
    where: {
      employe: { organisationId: orgId },
      date: { gte: jours[0] ?? "0000-00-00", lte: jours[jours.length - 1] ?? "9999-99-99" },
    },
    select: { employeId: true, date: true, type: true },
  });
  const indispoParEmploye = new Map<string, { date: string; type: string }[]>();
  for (const i of indisponibilites) {
    const list = indispoParEmploye.get(i.employeId) ?? [];
    list.push({ date: i.date, type: i.type });
    indispoParEmploye.set(i.employeId, list);
  }

  const isoDay = (d: Date): number => (d.getUTCDay() === 0 ? 7 : d.getUTCDay());

  const lignes: {
    employeId: string;
    name: string;
    poste: string | null;
    joursTravailles: number;
    retardMinutes: number;
    heuresSupMinutes: number;
    joursAutorises: number;
    absences: number;
    montantBase: number;
    montantSup: number;
    montantTotal: number;
    pdfUrl: string;
  }[] = [];

  for (const employe of employes) {
    const scansEmploye = scans.filter((s) => s.sujetId === employe.id);

    // Jours travaillés : dates avec au moins une entrée.
    const joursAvecEntree = new Set(
      scansEmploye.filter((s) => s.direction === "ENTRY").map((s) => s.serverTime.toISOString().slice(0, 10))
    );

    // Retards cumulés (deviceMeta.retardMinutes des ENTRY).
    const retardMinutes = scansEmploye
      .filter((s) => s.direction === "ENTRY")
      .reduce((sum, s) => sum + (parseDeviceMeta(s.deviceMeta).retardMinutes ?? 0), 0);

    // Heures supplémentaires : EXIT au-delà de l'endHour de l'affectation de la boutique.
    const affectationsByUnite = new Map(employe.affectations.map((a) => [a.uniteId, a]));
    let heuresSupMinutes = 0;
    for (const scan of scansEmploye) {
      if (scan.direction !== "EXIT" || !scan.uniteId) continue;
      const aff = affectationsByUnite.get(scan.uniteId);
      if (!aff) continue;
      const exitMin = scan.serverTime.getUTCHours() * 60 + scan.serverTime.getUTCMinutes();
      heuresSupMinutes += Math.max(0, exitMin - aff.endHour * 60);
    }

    // Absences : jours d'affectation du mois sans aucune entrée (hors jours futurs
    // du mois en cours). Les jours autorisés (permission/congé/maladie/férié)
    // déclarés par le patron sont EXCLUS — pas d'alerte, pas de retenue.
    const joursAutorises = new Set(
      (indispoParEmploye.get(employe.id) ?? []).filter((i) => jours.includes(i.date)).map((i) => i.date)
    );
    const joursAttendus = new Set<string>();
    for (const aff of employe.affectations) {
      const joursAff = aff.days.split(",").map((s) => s.trim());
      for (const jour of jours) {
        if (moisCourant === mois && jour > aujourdhui) continue;
        if (joursAutorises.has(jour)) continue; // jour autorisé = jamais un jour d'absence attendu
        const date = new Date(`${jour}T00:00:00.000Z`);
        if (joursAff.includes(String(isoDay(date)))) joursAttendus.add(jour);
      }
    }
    const absences = [...joursAttendus].filter((j) => !joursAvecEntree.has(j)).length;

    // Détail des jours autorisés (libellé exact dans la fiche PDF).
    const parType = new Map<string, number>();
    for (const i of indispoParEmploye.get(employe.id) ?? []) {
      if (jours.includes(i.date)) parType.set(i.type, (parType.get(i.type) ?? 0) + 1);
    }
    const detailAutorises = [...parType.entries()]
      .map(([t, n]) => `${LABELS_INDISPONIBILITE[t] ?? t} ×${n}`)
      .join(", ");

    // Montants (FCFA).
    const montantBase = Math.max(0, employe.salaireBase - Math.round((employe.salaireBase / 26) * absences));
    const montantSup = Math.round((heuresSupMinutes / 60) * employe.tauxHeureSup);
    const montantTotal = montantBase + montantSup;

    // Fiche PDF individuelle (pièce jointe stockée sur la ligne de paie).
    const nomPropre = formatNomPropre(employe.user.name);
    const fiche: PdfLine[] = [
      { type: "title", text: `Fiche de paie — ${mois}` },
      { type: "subtitle", text: `${nomPropre}${employe.poste ? ` — ${employe.poste}` : ""} · ${organisation.name}` },
      { type: "rule" },
      { type: "kv", label: "Jours travaillés", value: `${joursAvecEntree.size} jour(s)` },
      { type: "kv", label: "Jours autorisés (permission/congé/maladie/férié)", value: `${joursAutorises.size} jour(s)${detailAutorises ? ` — ${detailAutorises}` : ""} — sans retenue` },
      { type: "kv", label: "Retards cumulés", value: minutesEnHeures(retardMinutes) },
      { type: "kv", label: "Heures supplémentaires", value: minutesEnHeures(heuresSupMinutes) },
      { type: "kv", label: "Absences non autorisées", value: `${absences} jour(s)` },
      { type: "kv", label: `Salaire (${employe.salaryType.toLowerCase()})`, value: formatFcfa(employe.salaireBase) },
      { type: "kv", label: "Montant de base (retenue absences non autorisées)", value: formatFcfa(montantBase) },
      { type: "kv", label: "Heures supplémentaires", value: formatFcfa(montantSup) },
      { type: "space", h: 6 },
      { type: "text", text: `NET À PAYER : ${formatFcfa(montantTotal)}`, bold: true, size: 13, color: [0.024, 0.31, 0.23] },
      { type: "space", h: 4 },
      { type: "text", text: "Calculé automatiquement au réel depuis le journal de pointage SmartOne (anti-triche : selfie + GPS + QR rotatif)." },
    ];
    const ficheUrl = pdfDataUrl(buildPdf(fiche, `SmartOne — Fiche de paie ${nomPropre} — ${mois}`));

    const ligne = await db.lignePaie.upsert({
      where: { periodeId_employeId: { periodeId: periode.id, employeId: employe.id } },
      create: {
        periodeId: periode.id,
        employeId: employe.id,
        joursTravailles: joursAvecEntree.size,
        joursAutorises: joursAutorises.size,
        retardMinutes,
        heuresSupMinutes,
        absences,
        montantBase,
        montantSup,
        montantTotal,
        pdfUrl: ficheUrl,
      },
      update: {
        joursTravailles: joursAvecEntree.size,
        joursAutorises: joursAutorises.size,
        retardMinutes,
        heuresSupMinutes,
        absences,
        montantBase,
        montantSup,
        montantTotal,
        pdfUrl: ficheUrl,
      },
    });

    lignes.push({
      employeId: ligne.employeId,
      name: nomPropre,
      poste: employe.poste,
      joursTravailles: ligne.joursTravailles,
      joursAutorises: ligne.joursAutorises,
      retardMinutes: ligne.retardMinutes,
      heuresSupMinutes: ligne.heuresSupMinutes,
      absences: ligne.absences,
      montantBase: ligne.montantBase,
      montantSup: ligne.montantSup,
      montantTotal: ligne.montantTotal,
      pdfUrl: ligne.pdfUrl ?? ficheUrl,
    });
  }

  lignes.sort((a, b) => a.name.localeCompare(b.name, "fr"));

  // PDF récapitulatif global (retourné dans pdfUrl).
  const recap: PdfLine[] = [
    { type: "title", text: "Récapitulatif de paie" },
    { type: "subtitle", text: `${organisation.name} — Mois ${mois} — ${lignes.length} employé(s)` },
    { type: "rule" },
    {
      type: "table",
      headers: ["Employé", "Jours", "Retards", "H. sup", "Perm.", "Abs.", "Base", "Total"],
      widths: [105, 38, 55, 50, 40, 38, 72, 78],
      rows: lignes.length
        ? lignes.map((l) => [
            l.name,
            `${l.joursTravailles}`,
            minutesEnHeures(l.retardMinutes),
            minutesEnHeures(l.heuresSupMinutes),
            `${l.joursAutorises}`,
            `${l.absences}`,
            formatFcfa(l.montantBase).replace(" FCFA", ""),
            formatFcfa(l.montantTotal).replace(" FCFA", ""),
          ])
        : [["Aucun employé actif", "-", "-", "-", "-", "-", "-", "-"]],
    },
    { type: "space", h: 6 },
    {
      type: "text",
      text: `Total de la masse salariale : ${formatFcfa(lignes.reduce((sum, l) => sum + l.montantTotal, 0))}`,
      bold: true,
    },
    { type: "text", text: "Montants en FCFA. Base = salaire − salaire÷26×absences non autorisées. Sup = heures au-delà de l'horaire prévu × taux." },
    { type: "text", text: "Perm. = jours autorisés (permission, congé, maladie, jour férié) déclarés par le patron — jamais comptés absents, aucune retenue." },
  ];
  const recapUrl = pdfDataUrl(buildPdf(recap, `SmartOne — Paie ${organisation.name} — ${mois}`));

  return jsonOk({
    periode: { id: periode.id, mois: periode.mois, statut: periode.statut },
    lignes,
    pdfUrl: recapUrl,
  });
}
