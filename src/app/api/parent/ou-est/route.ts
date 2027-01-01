// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Onglet « Où est [prénom] ? » : frise horodatée du jour
// construite à partir des SCANS RÉELS (journal infalsifiable). N'affiche que
// les étapes ACTIVES pour cette école et cet enfant : montée/descente bus
// seulement si le module bus est actif et l'enfant affecté, cantine seulement
// si le module cantine est actif et l'enfant abonné. Un jour de fermeture
// (vacances, férié, week-end) : aucune étape — le parent voit « Pas d'école
// aujourd'hui ». En haut : « Dernier scan connu » (date, heure, type), même
// si ce scan date d'un autre jour, avec mention hors horaires / jour fermé.
// Position du bus pendant les trajets si un scan BUS récent a une position GPS.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { isModuleActive, organisationOrgKey, requireModule } from "@/core/modules";
import { libelleClasse, dakarDateStr, dakarHourMinute, jourStateForEleves, statutEntreeScan, scheduleStateFor } from "@/core/school";
import { fermetureLe } from "@/core/cameleon";
import { parseOrgConfig } from "@/core/org";

export type EtapeFrise = {
  key: string;
  label: string;
  heure: string | null;
  iso: string | null;
};

export type DernierScanDto = {
  /** Type de scan : « Sortie de l'école », « Montée dans le bus »… */
  label: string;
  at: string;
  /** Scan réalisé un jour de fermeture (vacances, férié, week-end). */
  jourFerme: boolean;
  /** Scan réalisé hors horaires d'école (ex. 22h31) sur un jour d'école. */
  horsHoraires: boolean;
};

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const eleveId = new URL(request.url).searchParams.get("eleveId");
  if (!eleveId) return jsonError("eleveId requis", 400);

  // Le parent connecté doit être tuteur de l'élève.
  const lien = await db.tuteur.findFirst({
    where: { eleveId, userId: user.id },
    include: {
      eleve: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          sexe: true,
          organisationId: true,
          classe: { select: { name: true, details: true } },
        },
      },
    },
  });
  if (!lien) return jsonError("Accès réservé au tuteur de cet élève", 403);
  const eleve = lien.eleve;
  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "ou_est_enfant");
  if (moduleError) return moduleError;

  const today = dakarDateStr();
  const { start, end } = { start: new Date(`${today}T00:00:00.000Z`), end: new Date(new Date(`${today}T00:00:00.000Z`).getTime() + 86_400_000) };
  const scans = await db.scans.findMany({
    where: {
      organisationId: eleve.organisationId,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      result: "ACCEPTED",
      serverTime: { gte: start, lt: end },
    },
    select: { direction: true, serverTime: true, gpsLat: true, gpsLng: true, busId: true },
    orderBy: { serverTime: "asc" },
  });

  const fmt = (d: Date) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

  // Jour de fermeture + horaires : un scan en dehors du jour d'école est
  // POSSIBLE mais doit être signalé clairement sur la frise. Marge raisonnable :
  // une arrivée un peu avant l'ouverture (ex. 07h41 pour 08h00) est normale ;
  // on ne marque que les scans réellement hors jour (vacances) ou très hors
  // horaires (ex. 22h31, plus d'une heure avant l'ouverture / après la fermeture).
  const fermetureJour = await fermetureLe(eleve.organisationId, today);
  const cfg = parseOrgConfig((await db.organisation.findUnique({ where: { id: eleve.organisationId }, select: { config: true } }))?.config ?? "{}");
  const scanHorsHoraires = (d: Date): boolean => {
    if (fermetureJour) return true;
    const st = statutEntreeScan(cfg, eleve.classe.details, d);
    if (st.statut !== "HORS_HORAIRE") return false;
    const s = scheduleStateFor({ orgConfig: cfg, classeDetails: eleve.classe.details, now: d });
    const MARGE = 90;
    return s.nowMin < s.ouvertureMin - MARGE || s.nowMin > s.fermetureMin + s.delaiBasculeMin;
  };

  // Dernier scan connu — TOUTES dates confondues (le parent doit toujours
  // pouvoir dire « le dernier scan remonte au 31 déc. à 22h31 »), avec mention
  // jour de fermeture / hors horaires.
  const dernierScanRow = await db.scans.findFirst({
    where: {
      organisationId: eleve.organisationId,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      result: "ACCEPTED",
      direction: { in: ["ENTRY", "EXIT", "BUS", "CANTINE"] },
    },
    select: { direction: true, serverTime: true },
    orderBy: { serverTime: "desc" },
  });
  let dernierScan: DernierScanDto | null = null;
  if (dernierScanRow) {
    const d = dernierScanRow.serverTime;
    const dateScan = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const fermetureScan = await fermetureLe(eleve.organisationId, dateScan);
    const stJour = scheduleStateFor({ orgConfig: cfg, classeDetails: eleve.classe.details, now: d });
    const stEntree = statutEntreeScan(cfg, eleve.classe.details, d);
    const MARGE = 90;
    const horsHoraires =
      !fermetureScan && stJour.jourOuvert && stEntree.statut === "HORS_HORAIRE" &&
      (stJour.nowMin < stJour.ouvertureMin - MARGE || stJour.nowMin > stJour.fermetureMin + stJour.delaiBasculeMin);
    const label =
      dernierScanRow.direction === "ENTRY"
        ? "Entrée à l'école"
        : dernierScanRow.direction === "EXIT"
          ? "Sortie de l'école"
          : dernierScanRow.direction === "CANTINE"
            ? "Passage à la cantine"
            : dakarHourMinute(d).hour < 12
              ? "Montée dans le bus"
              : "Descente du bus";
    dernierScan = { label, at: d.toISOString(), jourFerme: Boolean(fermetureScan) || !stJour.jourOuvert, horsHoraires };
  }

  // Services ACTIFS pour cette école et cet enfant : aucune étape fantôme
  // « en attente » pour la cantine ou le bus non mis en place.
  const busActif = await isModuleActive(organisationOrgKey(eleve.organisationId), "bus");
  const cantineActif = await isModuleActive(organisationOrgKey(eleve.organisationId), "cantine");
  const [busInscrit, cantineInscrit] = busActif || cantineActif
    ? await Promise.all([
        busActif ? db.affectationBus.findFirst({ where: { eleveId: eleve.id }, select: { id: true } }) : Promise.resolve(null),
        cantineActif ? db.abonnementCantine.findFirst({ where: { eleveId: eleve.id, statut: "ACTIVE" }, select: { id: true } }) : Promise.resolve(null),
      ])
    : [null, null];

  // Étapes réalisées seulement si le service existe — l'entrée et la sortie
  // de l'école (présence) restent la base de la frise.
  const monteeBus = busInscrit ? (scans.find((s) => s.direction === "BUS" && s.serverTime.getHours() < 12) ?? null) : null;
  const descenteBus = busInscrit ? ([...scans].reverse().find((s) => s.direction === "BUS" && s.serverTime.getHours() >= 12) ?? null) : null;
  const passageCantine = cantineInscrit ? (scans.find((s) => s.direction === "CANTINE") ?? null) : null;

  const etape = (key: string, label: string, s: { serverTime: Date } | null): EtapeFrise => ({
    key,
    label,
    heure: s ? fmt(s.serverTime) : null,
    iso: s ? s.serverTime.toISOString() : null,
  });

  const jour = await jourStateForEleves(eleve.organisationId, [eleve.id], today);
  const state = jour.get(eleve.id);
  // Fermeture du jour : vacances / férié / week-end → aucune frise, le
  // parent voit « Pas d'école aujourd'hui » (jamais 7 étapes « en attente »).
  const stAujourdHui = scheduleStateFor({ orgConfig: cfg, classeDetails: eleve.classe.details });
  const ferme = fermetureJour
    ? { type: fermetureJour.type, label: fermetureJour.label }
    : !stAujourdHui.jourOuvert
      ? { type: "WEEKEND", label: "Week-end" }
      : null;

  const frise: (EtapeFrise & { horsHoraires?: boolean })[] = ferme
    ? []
    : [
        ...(busInscrit ? [etape("montee_bus", "Montée dans le bus", monteeBus)] : []),
        etape("arrivee_ecole", "Arrivée à l'école", state?.entreeAt ? { serverTime: state.entreeAt } : null),
        ...(cantineInscrit ? [etape("cantine", "Cantine", passageCantine)] : []),
        etape("sortie_ecole", "Sortie de l'école", state?.sortieAt ? { serverTime: state.sortieAt } : null),
        ...(busInscrit ? [etape("descente_bus", "Descente du bus", descenteBus)] : []),
      ];
  // Étapes réalisées HORS jour d'école / hors horaires (scan 22h31, passage
  // pendant les vacances…) → affichage explicite côté parent.
  for (const st of frise) {
    if (st.iso && scanHorsHoraires(new Date(st.iso))) st.horsHoraires = true;
  }

  // Position du bus (module bus + GPS du dernier scan bus du jour).
  let busPosition: { lat: number; lng: number; heure: string; busName: string | null } | null = null;
  const dernierBus = [...scans].reverse().find((s) => s.direction === "BUS" && s.gpsLat !== null && s.gpsLng !== null);
  if (dernierBus && dernierBus.gpsLat !== null && dernierBus.gpsLng !== null) {
    const affectation = await db.affectationBus.findFirst({
      where: { eleveId: eleve.id },
      include: { bus: { select: { name: true } } },
    });
    busPosition = {
      lat: dernierBus.gpsLat,
      lng: dernierBus.gpsLng,
      heure: fmt(dernierBus.serverTime),
      busName: affectation?.bus.name ?? null,
    };
  }

  const eleveUrgence = await db.eleve.findUnique({
    where: { id: eleve.id },
    select: { urgenceActive: true, urgenceSource: true },
  });

  return jsonOk({
    eleve: { firstName: eleve.firstName, sexe: eleve.sexe, classeName: libelleClasse(eleve.classe.name) },
    date: today,
    ferme,
    frise,
    dernierScan,
    busPosition,
    urgence: { active: eleveUrgence?.urgenceActive ?? false, source: eleveUrgence?.urgenceSource ?? null },
  });
}
