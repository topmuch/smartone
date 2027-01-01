// ─────────────────────────────────────────────────────────────
// SCHOOL — LE SCAN VIGILE (GARDIEN | DIRECTEUR de l'organisation).
// Bloc 2 — détection AUTOMATIQUE entrée/sortie (point 1) :
//   a) code « ELV-XXXXXX » → si l'élève n'a pas d'entrée en cours aujourd'hui
//      le scan est une ENTRÉE, sinon une SORTIE (direction « AUTO » par
//      défaut ; ENTRY/EXIT restent disponibles en mode secours).
//   b) code « TUT-<tuteurId> » / « AUT-<personneAutoriseeId> » → finalise une
//      sortie TUTEUR_REQUIS directement (point 13 — pas d'écran de sélection).
//   c) action « ANNULER_SORTIE » → annule une sortie en attente (point 10).
// Chaque événement (accepté OU refusé) écrit dans le journal unifié via
// appendScan (horodatage serveur). Les réponses portent :
//   • entryStatut / retardMin (point 6/7 — à l'heure, retard X min, hors horaire)
//   • alerteParent = preuve d'envoi aux tuteurs (point 8/16)
//   • recuperateur (photo du tuteur pour la sortie confirmée — point 13)
//   • téléphones MASQUÉS (point 12) et accords « récupéré(e) » (point 15).
// ─────────────────────────────────────────────────────────────
import { desactiverUrgenceSiActive, fermetureLe } from "@/core/cameleon";
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre, notifyOrgMembers, parseOrgConfig } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import { requireModule, organisationOrgKey } from "@/core/modules";
import {
  closeAlerteOnArrivee,
  dakarDateStr,
  formatHHhMM,
  scheduleStateFor,
  jourStateForEleves,
  sortieModeOfClasse,
  relationLabel,
  maskPhoneFr,
  accordF,
  statutEntreeScan,
  notifierParentsScanEleve,
} from "@/core/school";

type ScanResponse = {
  status: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
  reason?: string;
  annulee?: boolean;
  eleve: {
    id: string;
    firstName: string;
    lastName: string;
    sexe: "M" | "F";
    photoUrl: string | null;
    classeName: string;
    carteCode: string;
  } | null;
  jour: { entreeAt: string | null; sortieAt: string | null };
  /** Point 6/7 — statut de l'entrée du jour calculé côté serveur. */
  entryStatut?: "A_L_HEURE" | "RETARD" | "HORS_HORAIRE";
  retardMin?: number;
  /** Scan effectué un jour de fermeture ou hors horaires : journalisé comme
   *  preuve « hors jour d'école », direction alertée — ni présent ni absent. */
  horsJourEcole?: boolean;
  /** Point 8/16 — preuve d'alerte aux parents affichée au vigile. */
  alerteParent?: { envoyee: boolean; tuteur: string | null; heure: string } | null;
  /** Point 13 — personne qui récupère (photo affichée à la sortie confirmée). */
  recuperateur?: { type: "TUTEUR" | "AUTORISE"; id: string; name: string; photoUrl: string; relation: string } | null;
  tuteurs?: { id: string; name: string; phone: string; relation: string; photoUrl: string; peutRecuperer: boolean }[];
  /** Liste fusionnée (règle 18) : tuteurs + personnes autorisées à récupérer
   *  — téléphones MASQUÉS (point 12). */
  personnes?: { type: "TUTEUR" | "AUTORISE"; id: string; name: string; relation: string; photoUrl: string; phone?: string }[];
  alerts: string[];
};

function ok(partial: Partial<ScanResponse> & { status: ScanResponse["status"] }): ScanResponse {
  return { eleve: null, jour: { entreeAt: null, sortieAt: null }, alerts: [], ...partial };
}

/** Extrait le code utile d'un contenu de QR (accepte l'URL publique /e/<code>). */
function extractCode(raw: string): string {
  const value = raw.trim();
  const idx = value.lastIndexOf("/e/");
  if (idx >= 0) {
    try {
      return decodeURIComponent(value.slice(idx + 3)).trim();
    } catch {
      return value.slice(idx + 3).trim();
    }
  }
  return value;
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const rawDirection = body?.direction;
  // Point 1 — détection automatique : direction absente ou « AUTO ». Les
  // valeurs ENTRY/EXIT restent réservées au mode secours du poste de vigile.
  const directionValide = rawDirection === undefined || rawDirection === null || rawDirection === "AUTO" || rawDirection === "ENTRY" || rawDirection === "EXIT";
  if (!directionValide) {
    return jsonError("direction invalide : ENTRY, EXIT ou AUTO attendu", 400);
  }
  const direction: "ENTRY" | "EXIT" | "AUTO" = rawDirection ?? "AUTO";
  const action = typeof body?.action === "string" ? body.action : "";
  const rawCode = typeof body?.code === "string" ? body.code.trim() : "";
  if (action !== "ANNULER_SORTIE" && !rawCode) return jsonError("code requis", 400);
  const code = extractCode(rawCode);
  const method = body?.method === "MANUEL" ? "MANUEL" : "QR_STATIQUE";

  // Résolution de l'organisation : body.orgId, sinon l'unique école du vigile.
  let orgId = typeof body?.orgId === "string" ? body.orgId : null;
  if (!orgId) {
    const memberships = await db.membreOrganisation.findMany({
      where: { userId: user.id, status: "ACTIVE", role: { in: ["GARDIEN", "DIRECTEUR"] } },
      include: { organisation: { select: { type: true } } },
    });
    const schools = memberships.filter((m) => m.organisation.type === "SCHOOL");
    if (schools.length === 1) orgId = schools[0]?.organisationId ?? null;
    else return jsonError("Précisez l'organisation (orgId) — plusieurs écoles possibles", 400);
  }
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "presence");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["GARDIEN", "DIRECTEUR"], user.role);
  if (err) return err;

  const today = dakarDateStr();

  // ── ACTION — annulation d'une sortie en attente (point 10) :
  // l'élève est remis en statut Présent (aucune sortie n'a été enregistrée)
  // et l'annulation est tracée dans le journal infalsifiable.
  if (action === "ANNULER_SORTIE") {
    const eleveId = typeof body?.eleveId === "string" ? body.eleveId : "";
    if (!eleveId) return jsonError("eleveId requis", 400);
    const eleve = await db.eleve.findFirst({
      where: { id: eleveId, organisationId: orgId },
      include: { classe: true },
    });
    if (!eleve) return jsonError("Élève introuvable dans cette école", 404);
    const jourState = (await jourStateForEleves(orgId, [eleve.id], today)).get(eleve.id);
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "EXIT",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: "Sortie en attente annulée par le vigile — élève reste présent",
      deviceMeta: JSON.stringify({ annulation: true }),
    });
    return jsonOk(
      ok({
        status: "ACCEPTED",
        annulee: true,
        reason: "Sortie annulée",
        eleve: eleveDto(eleve),
        jour: jourToDto(jourState),
        alerts: [`${eleve.firstName} ${eleve.lastName} reste présent${accordF(eleve.sexe)} dans l'école`],
      })
    );
  }

  // ── FORME B — QR remise « TUT-<tuteurId> » ou « AUT-<personneAutoriseeId> » :
  // finalise DIRECTEMENT la sortie TUTEUR_REQUIS (point 13 : pas de sélection
  // de photo — l'écran « Sortie confirmée » affiche la photo du récupérateur).
  const upperCode = code.toUpperCase();
  if (upperCode.startsWith("TUT-") || upperCode.startsWith("AUT-")) {
    if (direction === "ENTRY") {
      return jsonError("Le QR tuteur/personne autorisée finalise une sortie : direction EXIT ou AUTO attendue", 400);
    }
    const remiseId = code.slice(4).trim();
    const typeRecup: "TUTEUR" | "AUTORISE" = upperCode.startsWith("TUT-") ? "TUTEUR" : "AUTORISE";
    const tuteur = typeRecup === "TUTEUR"
      ? await db.tuteur.findUnique({
          where: { id: remiseId },
          include: { eleve: { include: { classe: true } } },
        })
      : null;
    const personne = typeRecup === "AUTORISE"
      ? await db.personneAutorisee.findUnique({
          where: { id: remiseId },
          include: { eleve: { include: { classe: true } } },
        })
      : null;
    const fiche = typeRecup === "TUTEUR" ? tuteur : personne;
    if (!fiche || fiche.eleve.organisationId !== orgId) {
      return jsonError("Personne autorisée introuvable dans cette école", 404);
    }
    if (!fiche.eleve.carteActive || fiche.eleve.statut !== "ACTIF") {
      return jsonOk(
        ok({
          status: "REFUSED",
          reason: "Carte de l'élève désactivée par la direction",
          eleve: eleveDto(fiche.eleve),
          alerts: [],
        })
      );
    }
    const eleveId = typeof body?.eleveId === "string" ? body.eleveId : fiche.eleveId;
    if (eleveId !== fiche.eleveId) {
      return jsonOk(
        ok({
          status: "REFUSED",
          reason: "Cette personne ne correspond pas à cet élève",
          eleve: eleveDto(fiche.eleve),
          alerts: [],
        })
      );
    }
    const eleve = fiche.eleve;
    const jourState = (await jourStateForEleves(orgId, [eleve.id], today)).get(eleve.id);
    const pendingEntry = jourState?.entreeAt && (!jourState.sortieAt || jourState.sortieAt < jourState.entreeAt);
    if (!pendingEntry) {
      await appendScan({
        organisationId: orgId,
        uniteId: eleve.classeId,
        direction: "EXIT",
        sujetType: "ELEVE",
        sujetId: eleve.id,
        personName: `${eleve.firstName} ${eleve.lastName}`,
        scannerUserId: user.id,
        scannerName: user.name,
        method,
        result: "REFUSED",
        reason: "Aucune sortie en attente pour cet élève",
        deviceMeta: JSON.stringify({ recupType: typeRecup, recupId: fiche.id, recupName: fiche.name }),
      });
      return jsonOk(
        ok({
          status: "REFUSED",
          reason: "Aucune sortie en attente pour cet élève",
          eleve: eleveDto(eleve),
          jour: jourToDto(jourState),
          alerts: [],
        })
      );
    }
    const autorise = typeRecup === "TUTEUR" ? tuteur?.peutRecuperer !== false : personne?.active !== false;
    if (!autorise) {
      await appendScan({
        organisationId: orgId,
        uniteId: eleve.classeId,
        direction: "EXIT",
        sujetType: "ELEVE",
        sujetId: eleve.id,
        personName: `${eleve.firstName} ${eleve.lastName}`,
        scannerUserId: user.id,
        scannerName: user.name,
        method,
        result: "REFUSED",
        reason: "Personne non autorisée à récupérer cet élève",
        deviceMeta: JSON.stringify({ recupType: typeRecup, recupId: fiche.id, recupName: fiche.name }),
      });
      return jsonOk(
        ok({
          status: "REFUSED",
          reason: "Personne non autorisée à récupérer cet élève",
          eleve: eleveDto(eleve),
          jour: jourToDto(jourState),
          alerts: [],
        })
      );
    }

    const now = new Date();
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "EXIT",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "ACCEPTED",
      deviceMeta: JSON.stringify({ recupType: typeRecup, recupId: fiche.id, recupName: fiche.name, recupRelation: fiche.relation }),
    });

    // Règle 19 — alerte de sortie aux tuteurs avec heure exacte + récupérateur,
    // accordée au sexe de l'élève (point 15), avec preuve d'envoi (point 16).
    const nomEleve = `${eleve.firstName} ${eleve.lastName}`;
    const nowLabel = formatHHhMM(now);
    const ef = accordF(eleve.sexe);
    const titreSortie = `🔵 ${nomEleve} est sorti${ef} à ${nowLabel}, récupéré${ef} par ${fiche.name}`;
    const alerteParent = await notifierParentsScanEleve(eleve.id, titreSortie);

    return jsonOk(
      ok({
        status: "ACCEPTED",
        eleve: eleveDto(eleve),
        jour: {
          entreeAt: jourState?.entreeAt?.toISOString() ?? null,
          sortieAt: now.toISOString(),
        },
        recuperateur: {
          type: typeRecup,
          id: fiche.id,
          name: fiche.name,
          photoUrl: fiche.photoUrl,
          relation: relationLabel(fiche.relation),
        },
        alerteParent,
        alerts: [`Sortie confirmée — récupéré${ef} par ${fiche.name}`],
      })
    );
  }

  // ── FORME A — QR élève « ELV-XXXXXX » ──
  const eleve = await db.eleve.findFirst({
    where: { carteCode: code.toUpperCase(), organisationId: orgId },
    include: {
      classe: true,
      tuteurs: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      personnesAutorisees: { where: { active: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!eleve) {
    await appendScan({
      organisationId: orgId,
      direction: direction === "AUTO" ? "ENTRY" : direction,
      sujetType: "ELEVE",
      sujetId: `INCONNU:${code.slice(0, 60)}`,
      personName: code.slice(0, 40) || "Code inconnu",
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: "Code inconnu dans cette école",
    });
    return jsonOk(ok({ status: "REFUSED", reason: "Code inconnu dans cette école", alerts: [] }));
  }
  if (eleve.statut !== "ACTIF") {
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: direction === "AUTO" ? "ENTRY" : direction,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason: "Élève sorti de l'école",
    });
    return jsonOk(
      ok({ status: "REFUSED", reason: "Élève sorti de l'école", eleve: eleveDto(eleve), alerts: [] })
    );
  }
  if (!eleve.carteActive) {
    const reason = "Carte QR désactivée par la direction";
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: direction === "AUTO" ? "ENTRY" : direction,
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason,
    });
    // Les directeurs sont avertis de chaque tentative sur une carte bloquée.
    await notifyOrgMembers(orgId, {
      roles: ["DIRECTEUR"],
      title: "Scan refusé — carte désactivée",
      body: `${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) : tentative de scan à ${formatHHhMM(new Date())} sur une carte désactivée.`,
      type: "WARNING",
    }).catch(() => undefined);
    return jsonOk(
      ok({ status: "REFUSED", reason, eleve: eleveDto(eleve), alerts: ["La direction a été notifiée"] })
    );
  }

  const jourState = (await jourStateForEleves(orgId, [eleve.id], today)).get(eleve.id);
  const pendingEntry = Boolean(jourState?.entreeAt && (!jourState?.sortieAt || jourState.sortieAt < jourState.entreeAt));

  // Point 1 — détection automatique : l'élève est déjà présent → SORTIE,
  // sinon → ENTRÉE. Le mode secours peut forcer ENTRY/EXIT explicitement.
  const effDirection: "ENTRY" | "EXIT" = direction === "AUTO" ? (pendingEntry ? "EXIT" : "ENTRY") : direction;

  if (effDirection === "ENTRY") {
    if (pendingEntry && jourState?.entreeAt) {
      const reason = `Déjà entré à ${formatHHhMM(jourState.entreeAt)}`;
      await appendScan({
        organisationId: orgId,
        uniteId: eleve.classeId,
        direction: "ENTRY",
        sujetType: "ELEVE",
        sujetId: eleve.id,
        personName: `${eleve.firstName} ${eleve.lastName}`,
        scannerUserId: user.id,
        scannerName: user.name,
        method,
        result: "REFUSED",
        reason,
      });
      return jsonOk(
        ok({ status: "REFUSED", reason, eleve: eleveDto(eleve), jour: jourToDto(jourState), alerts: [] })
      );
    }
    const now = new Date();
    // Scan hors jour d'école / hors horaires : le scan reste POSSIBLE (l'enfant
    // doit toujours pouvoir entrer / sortir) mais il est MARQUÉ dans le journal
    // infalsifiable et la direction est alertée (vacances, 22h31…). Marge
    // raisonnable : une entrée un peu avant l'ouverture (07h41 pour 08h00) est
    // normale — on ne signale que les fermetures et les scans très hors horaires.
    const fermetureJour = await fermetureLe(orgId, today);
    const org = await db.organisation.findUnique({ where: { id: orgId }, select: { config: true } });
    const statutEntree = statutEntreeScan(parseOrgConfig(org?.config ?? "{}"), eleve.classe.details, now);
    const MARGE_HORS_HORAIRE = 90;
    const tresHorsHoraires = (() => {
      if (statutEntree.statut !== "HORS_HORAIRE") return false;
      const s = scheduleStateFor({ orgConfig: parseOrgConfig(org?.config ?? "{}"), classeDetails: eleve.classe.details, now });
      return s.nowMin < s.ouvertureMin - MARGE_HORS_HORAIRE || s.nowMin > s.fermetureMin + s.delaiBasculeMin;
    })();
    const horsJourEcole = Boolean(fermetureJour) || tresHorsHoraires;
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "ENTRY",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "ACCEPTED",
      ...(horsJourEcole
        ? {
            reason: fermetureJour
              ? `Scan hors jour d'école — ${fermetureJour.label}`
              : "Scan hors horaires d'école",
            deviceMeta: JSON.stringify({ horsJourEcole: true, fermeture: fermetureJour?.label ?? null }),
          }
        : {}),
    });
    if (horsJourEcole) {
      await notifyOrgMembers(orgId, {
        roles: ["DIRECTEUR"],
        title: "Scan hors jour d'école / hors horaires",
        body: `${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) a été scanné à ${formatHHhMM(now)} alors que l'école est fermée${fermetureJour ? ` — ${fermetureJour.label}` : " / hors des horaires d'école"}. Le scan est journalisé comme preuve, mais il ne compte ni présent ni absent.`,
        type: "WARNING",
      }).catch(() => undefined);
    }
    // Une alerte « enfant non arrivé » ouverte aujourd'hui ? L'entrée la lève.
    const alerteLevee = horsJourEcole ? false : await closeAlerteOnArrivee(orgId, eleve.id).catch(() => false);
    // Mode caméléon : l'enfant est scanné → le mode urgence se coupe automatiquement.
    await desactiverUrgenceSiActive(eleve.id, "SCAN").catch(() => undefined);
    // Point 6/7 — statut de l'entrée (horaires classe > école, tolérance retard).
    const statut = statutEntree;
    // Règle 19 — chaque entrée notifie les tuteurs (accord de genre, point 15)
    // avec preuve d'envoi pour l'écran du vigile (point 8).
    const ef = accordF(eleve.sexe);
    const titreEntree = horsJourEcole
      ? `⚠️ ${eleve.firstName} ${eleve.lastName} scanné${ef} à ${formatHHhMM(now)} — hors jour d'école / hors horaires`
      : `✅ ${eleve.firstName} ${eleve.lastName} est arrivé${ef} à l'école à ${formatHHhMM(now)}`;
    const alerteParent = await notifierParentsScanEleve(eleve.id, titreEntree);
    return jsonOk(
      ok({
        status: "ACCEPTED",
        eleve: eleveDto(eleve),
        jour: { entreeAt: now.toISOString(), sortieAt: jourState?.sortieAt?.toISOString() ?? null },
        entryStatut: statut.statut,
        retardMin: statut.retardMin,
        horsJourEcole,
        alerteParent,
        alerts: [
          ...(horsJourEcole ? ["Scan hors jour d'école / hors horaires — la direction a été notifiée"] : []),
          ...(alerteLevee ? ["Arrivée enregistrée — l'alerte « non arrivé » du jour est levée"] : []),
        ],
      })
    );
  }

  // EXIT — règles de sortie
  if (!jourState?.entreeAt || jourState.entreeAt < (jourState.sortieAt ?? new Date(0))) {
    const reason = jourState?.entreeAt
      ? `Déjà sorti à ${formatHHhMM(jourState.sortieAt as Date)}`
      : "Sortie sans entrée";
    await appendScan({
      organisationId: orgId,
      uniteId: eleve.classeId,
      direction: "EXIT",
      sujetType: "ELEVE",
      sujetId: eleve.id,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      scannerUserId: user.id,
      scannerName: user.name,
      method,
      result: "REFUSED",
      reason,
    });
    if (!jourState?.entreeAt) {
      await notifyOrgMembers(orgId, {
        roles: ["DIRECTEUR"],
        title: "Sortie sans entrée",
        body: `${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) — tentative de sortie à ${formatHHhMM(new Date())} sans aucune entrée scannée aujourd'hui.`,
        type: "INFO",
      });
      return jsonOk(
        ok({
          status: "REFUSED",
          reason,
          eleve: eleveDto(eleve),
          jour: jourToDto(jourState),
          alerts: ["Les directeurs ont été notifiés"],
        })
      );
    }
    return jsonOk(
      ok({ status: "REFUSED", reason, eleve: eleveDto(eleve), jour: jourToDto(jourState), alerts: [] })
    );
  }

  const sortieMode = sortieModeOfClasse(eleve.classe);
  if (sortieMode === "TUTEUR_REQUIS" && !eleve.sortieAutonome) {
    // Règle 18 — liste fusionnée : tuteurs autorisés + personnes autorisées.
    // Point 12 — téléphones MASQUÉS : le numéro complet ne quitte jamais le serveur.
    const tuteursRecup = eleve.tuteurs
      .filter((t) => t.peutRecuperer)
      .map((t) => ({
        id: t.id,
        name: t.name,
        phone: maskPhoneFr(t.phone),
        relation: relationLabel(t.relation),
        photoUrl: t.photoUrl,
        peutRecuperer: t.peutRecuperer,
      }));
    const personnes = [
      ...tuteursRecup.map((t) => ({ type: "TUTEUR" as const, id: t.id, name: t.name, relation: t.relation, photoUrl: t.photoUrl, phone: t.phone })),
      ...eleve.personnesAutorisees.map((p) => ({
        type: "AUTORISE" as const,
        id: p.id,
        name: p.name,
        relation: p.relation,
        photoUrl: p.photoUrl,
        phone: maskPhoneFr(p.phone),
      })),
    ];
    return jsonOk(
      ok({
        status: "ATTENTE_TUTEUR",
        eleve: eleveDto(eleve),
        jour: jourToDto(jourState),
        tuteurs: tuteursRecup,
        personnes,
        alerts:
          personnes.length === 0
            ? ["Aucune personne autorisée — appelez la direction"]
            : [],
      })
    );
  }

  // Sortie acceptée : par un adulte autorisé (remise) ou autonome
  // (classe AUTONOME, ou élève autorisé par ses parents — coche verte gardien).
  const now = new Date();
  const autonome = eleve.sortieAutonome;
  await appendScan({
    organisationId: orgId,
    uniteId: eleve.classeId,
    direction: "EXIT",
    sujetType: "ELEVE",
    sujetId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    scannerUserId: user.id,
    scannerName: user.name,
    method,
    result: "ACCEPTED",
    deviceMeta: autonome ? JSON.stringify({ remise: "AUTONOME", autorisePar: "PARENT" }) : undefined,
  });
  // Sortie enregistrée : le mode caméléon se coupe immédiatement.
  await desactiverUrgenceSiActive(eleve.id, "SCAN").catch(() => undefined);
  const ef = accordF(eleve.sexe);
  const alerteParent = autonome
    ? await notifierParentsScanEleve(
        eleve.id,
        `🔵 ${eleve.firstName} ${eleve.lastName} est sorti${ef} seul${ef} à ${formatHHhMM(now)} (sortie autonome)`
      )
    : null;
  return jsonOk(
    ok({
      status: "ACCEPTED",
      eleve: eleveDto(eleve),
      jour: { entreeAt: jourState.entreeAt.toISOString(), sortieAt: now.toISOString() },
      alerteParent,
      alerts: autonome ? [`Sortie autonome autorisée par le parent — ${eleve.firstName} rentre seul${ef}`] : [],
    })
  );
}

// ── petits adaptateurs de forme ──

type EleveWithClasse = {
  id: string;
  firstName: string;
  lastName: string;
  sexe: string;
  photoUrl: string | null;
  carteCode: string;
  sortieAutonome: boolean;
  classe: { name: string };
};

function eleveDto(eleve: EleveWithClasse) {
  return {
    id: eleve.id,
    firstName: eleve.firstName,
    lastName: eleve.lastName,
    sexe: eleve.sexe === "M" ? ("M" as const) : ("F" as const),
    photoUrl: eleve.photoUrl,
    classeName: eleve.classe.name,
    carteCode: eleve.carteCode,
    sortieAutonome: eleve.sortieAutonome,
  };
}

type JourState = { entreeAt: Date | null; sortieAt: Date | null } | undefined;

function jourToDto(jour: JourState) {
  return {
    entreeAt: jour?.entreeAt?.toISOString() ?? null,
    sortieAt: jour?.sortieAt?.toISOString() ?? null,
  };
}
