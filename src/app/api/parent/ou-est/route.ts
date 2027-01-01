// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Onglet « Où est [prénom] ? » : frise horodatée du jour
// construite à partir des SCANS RÉELS (journal infalsifiable) :
// sortie résidence → montée bus → arrivée école → cantine → sortie école →
// descente bus → retour résidence. Chaque étape : heure du scan ou « en attente ».
// Position du bus pendant les trajets si un scan BUS récent a une position GPS.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { libelleClasse, dakarDateStr, jourStateForEleves, statutEntreeScan, scheduleStateFor } from "@/core/school";
import { fermetureLe } from "@/core/cameleon";
import { parseOrgConfig } from "@/core/org";

export type EtapeFrise = {
  key: string;
  label: string;
  heure: string | null;
  iso: string | null;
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

  const premier = (dirs: string[]) => scans.find((s) => dirs.includes(s.direction) && s.direction !== "EXIT") ?? null;
  const monteeBus = scans.find((s) => s.direction === "BUS" && s.serverTime.getHours() < 12) ?? null;
  const descenteBus = [...scans].reverse().find((s) => s.direction === "BUS" && s.serverTime.getHours() >= 12) ?? null;

  const etape = (key: string, label: string, s: { serverTime: Date } | null): EtapeFrise => ({
    key,
    label,
    heure: s ? fmt(s.serverTime) : null,
    iso: s ? s.serverTime.toISOString() : null,
  });

  const jour = await jourStateForEleves(eleve.organisationId, [eleve.id], today);
  const state = jour.get(eleve.id);
  const ferme = fermetureJour ? { type: fermetureJour.type, label: fermetureJour.label } : null;

  const frise: (EtapeFrise & { horsHoraires?: boolean })[] = [
    etape("sortie_residence", "Sortie de la résidence", null), // scan cité (futur pont inter-produits)
    etape("montee_bus", "Montée dans le bus", monteeBus),
    etape("arrivee_ecole", "Arrivée à l'école", state?.entreeAt ? { serverTime: state.entreeAt } : null),
    etape("cantine", "Cantine", premier(["CANTINE"])),
    etape("sortie_ecole", "Sortie de l'école", state?.sortieAt ? { serverTime: state.sortieAt } : null),
    etape("descente_bus", "Descente du bus", descenteBus),
    etape("retour_residence", "Retour à la résidence", null),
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
    busPosition,
    urgence: { active: eleveUrgence?.urgenceActive ?? false, source: eleveUrgence?.urgenceSource ?? null },
  });
}
