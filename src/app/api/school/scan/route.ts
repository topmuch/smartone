// ─────────────────────────────────────────────────────────────
// SCHOOL — LE SCAN VIGILE (GARDIEN | DIRECTEUR de l'organisation).
// Deux formes :
//   a) code « ELV-XXXXXX »  → scan élève (ENTRY | EXIT) avec règles de sortie
//   b) code « TUT-<tuteurId> » → finalise une sortie TUTEUR_REQUIS (qr tuteur)
// Chaque scan (accepté OU refusé) écrit dans le journal unifié via appendScan
// (horodatage serveur). Les refus notables notifient les directeurs.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre, notifyOrgMembers, parseOrgConfig } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import {
  closeAlerteOnArrivee,
  dakarDateStr,
  formatHHhMM,
  jourStateForEleves,
  sortieModeOfClasse,
  relationLabel,
  notifyTuteursWhatsApp,
} from "@/core/school";

type ScanResponse = {
  status: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
  reason?: string;
  eleve: {
    id: string;
    firstName: string;
    lastName: string;
    photoUrl: string | null;
    classeName: string;
    carteCode: string;
  } | null;
  jour: { entreeAt: string | null; sortieAt: string | null };
  tuteurs?: { id: string; name: string; phone: string; relation: string; photoUrl: string; peutRecuperer: boolean }[];
  /** Liste fusionnée (règle 18) : tuteurs + personnes autorisées à récupérer. */
  personnes?: { type: "TUTEUR" | "AUTORISE"; id: string; name: string; relation: string; photoUrl: string }[];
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
  const direction = body?.direction;
  if (direction !== "ENTRY" && direction !== "EXIT") {
    return jsonError("direction invalide : ENTRY ou EXIT attendu", 400);
  }
  const rawCode = typeof body?.code === "string" ? body.code.trim() : "";
  if (!rawCode) return jsonError("code requis", 400);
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
  const { error: err } = await requireMembre(orgId, user.id, ["GARDIEN", "DIRECTEUR"], user.role);
  if (err) return err;

  const today = dakarDateStr();

  // ── FORME B — QR remise « TUT-<tuteurId> » ou « AUT-<personneAutoriseeId> » :
  // finalise une sortie TUTEUR_REQUIS (règle 18 : la personne est obligatoirement
  // dans la liste des personnes autorisées de l'élève).
  const upperCode = code.toUpperCase();
  if (upperCode.startsWith("TUT-") || upperCode.startsWith("AUT-")) {
    if (direction !== "EXIT") return jsonError("Le QR tuteur/personne autorisée finalise une sortie : direction EXIT attendue", 400);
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

    // Règle 19 — alerte de sortie aux tuteurs avec heure exacte + récupérateur.
    const nomEleve = `${eleve.firstName} ${eleve.lastName}`;
    const nowLabel = formatHHhMM(now);
    const titreSortie = `🔵 ${nomEleve} est sorti(e) à ${nowLabel}, récupéré(e) par ${fiche.name}`;
    await notifierParentsScan(orgId, eleve.id, titreSortie);

    return jsonOk(
      ok({
        status: "ACCEPTED",
        eleve: eleveDto(eleve),
        jour: {
          entreeAt: jourState?.entreeAt?.toISOString() ?? null,
          sortieAt: now.toISOString(),
        },
        alerts: [`Sortie confirmée — récupéré par ${fiche.name}`],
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
      direction,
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
      direction,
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
      direction,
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

  if (direction === "ENTRY") {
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
    });
    // Une alerte « enfant non arrivé » ouverte aujourd'hui ? L'entrée la lève.
    const alerteLevee = await closeAlerteOnArrivee(orgId, eleve.id).catch(() => false);
    // Règle 19 — chaque entrée notifie les tuteurs avec l'heure exacte.
    const nomEleveEntree = `${eleve.firstName} ${eleve.lastName}`;
    const titreEntree = `✅ ${nomEleveEntree} est arrivé(e) à l'école à ${formatHHhMM(now)}`;
    await notifierParentsScan(orgId, eleve.id, titreEntree);
    return jsonOk(
      ok({
        status: "ACCEPTED",
        eleve: eleveDto(eleve),
        jour: { entreeAt: now.toISOString(), sortieAt: jourState?.sortieAt?.toISOString() ?? null },
        alerts: alerteLevee ? ["Arrivée enregistrée — l'alerte « non arrivé » du jour est levée"] : [],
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
    const tuteursRecup = eleve.tuteurs
      .filter((t) => t.peutRecuperer)
      .map((t) => ({
        id: t.id,
        name: t.name,
        phone: t.phone,
        relation: relationLabel(t.relation),
        photoUrl: t.photoUrl,
        peutRecuperer: t.peutRecuperer,
      }));
    const personnes = [
      ...tuteursRecup.map((t) => ({ type: "TUTEUR" as const, id: t.id, name: t.name, relation: t.relation, photoUrl: t.photoUrl })),
      ...eleve.personnesAutorisees.map((p) => ({
        type: "AUTORISE" as const,
        id: p.id,
        name: p.name,
        relation: p.relation,
        photoUrl: p.photoUrl,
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
  if (autonome) {
    // Règle 19 — les parents sont informés de la sortie autonome (heure exacte).
    const nomEleveSortie = `${eleve.firstName} ${eleve.lastName}`;
    const titreAutonome = `🔵 ${nomEleveSortie} est sorti(e) seul(e) à ${formatHHhMM(now)} (sortie autonome)`;
    await notifierParentsScan(orgId, eleve.id, titreAutonome);
  }
  return jsonOk(
    ok({
      status: "ACCEPTED",
      eleve: eleveDto(eleve),
      jour: { entreeAt: jourState.entreeAt.toISOString(), sortieAt: now.toISOString() },
      alerts: autonome ? ["Sortie autonome autorisée par le parent — remise à un adulte non requise"] : [],
    })
  );
}

// ── petits adaptateurs de forme ──

type EleveWithClasse = {
  id: string;
  firstName: string;
  lastName: string;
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

async function notifyUsersSafe(opts: { userIds: string[]; title: string; body: string }) {
  try {
    await notifyUsers({ ...opts, type: "CHILD_HOME", push: true });
  } catch (e) {
    console.error("[school-scan] notification parents échouée:", e);
  }
}

/** Règle 19 — alerte d'entrée/sortie : comptes PWA (in-app + push) pour les
 *  tuteurs liés à un compte, WhatsApp (fallback SMS) pour les autres.
 *  Best-effort : jamais d'erreur renvoyée au vigile. */
async function notifierParentsScan(orgId: string, eleveId: string, titre: string) {
  try {
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId },
      select: { id: true, userId: true },
    });
    const accountIds = tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v));
    if (accountIds.length > 0) {
      await notifyUsersSafe({
        userIds: accountIds,
        title: titre,
        body: `${titre}. Message automatique SmartOne — heure horodatée par le serveur.`,
      });
    }
    const sansCompte = tuteurs.filter((t) => !t.userId).map((t) => t.id);
    if (sansCompte.length > 0) {
      await notifyTuteursWhatsApp(eleveId, titre, { onlyIds: sansCompte });
    }
  } catch (e) {
    console.error("[school-scan] alerte parents échouée:", e);
  }
}
