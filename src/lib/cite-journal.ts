// ─────────────────────────────────────────────────────────────
// JOURNAL INFALSIFIABLE — SMART CITÉ
// La cité vit sur Residence/Logement (pas d'organisation gérée), mais le
// journal infalsifiable `scans` (payloadHash/prevHash, même moteur que Smart
// School et Smart Business) exige un organisationId réel (clé étrangère).
// Chaque résidence obtient donc son OMBRE organisation de type CITE —
// créée paresseusement, jamais affichée — et tous les événements y sont
// chaînés : entrée, sortie, refus avec motif, création, envoi WhatsApp,
// révocation, prolongation, suspension, retrait du personnel.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { appendScan } from "@/core/scan-journal";

/** Ombre organisation CITE d'une résidence (idempotent, best effort). */
export async function getOrCreateCiteOrganisation(
  residenceId: string,
  residenceName: string
): Promise<string | null> {
  try {
    const existing = await db.organisation.findFirst({
      where: { type: "CITE", config: { contains: `"residenceId":"${residenceId}"` } },
      select: { id: true },
    });
    if (existing) return existing.id;
    const created = await db.organisation.create({
      data: {
        name: residenceName || "Résidence Smart Cité",
        type: "CITE",
        status: "ACTIVE",
        config: JSON.stringify({ residenceId, journal: true }),
      },
      select: { id: true },
    });
    return created.id;
  } catch {
    // Le journal ne doit JAMAIS bloquer un scan ou une action résident.
    return null;
  }
}

type CiteJournalEvent = {
  residenceId: string;
  residenceName: string;
  /** ENTRY | EXIT | EVENT (événement non-scan : création, révocation…) */
  direction: "ENTRY" | "EXIT" | "EVENT";
  /** MEMBER | INVITE | STAFF */
  sujetType: "MEMBER" | "INVITE" | "STAFF";
  sujetId: string;
  personName: string;
  scannerUserId?: string | null;
  scannerName?: string | null;
  /** QR_STATIQUE | MANUEL | SYSTEM */
  method?: "QR_STATIQUE" | "MANUEL" | "SYSTEM";
  result: "ACCEPTED" | "REFUSED";
  reason?: string;
};

/** Écrit un événement cité dans le journal infalsifiable (jamais bloquant). */
export async function journalCiteEvent(event: CiteJournalEvent): Promise<void> {
  try {
    const orgId = await getOrCreateCiteOrganisation(event.residenceId, event.residenceName);
    if (!orgId) return;
    await appendScan({
      organisationId: orgId,
      direction: event.direction,
      sujetType: event.sujetType,
      sujetId: event.sujetId,
      personName: event.personName,
      scannerUserId: event.scannerUserId ?? undefined,
      scannerName: event.scannerName ?? undefined,
      method: event.method ?? "QR_STATIQUE",
      result: event.result,
      reason: event.reason,
      deviceMeta: JSON.stringify({ produit: "CITE" }),
    });
  } catch {
    // Best effort : une erreur de journal ne casse jamais le parcours.
  }
}

/** Motifs courts et stables pour les événements non-scan (lisibles en audit). */
export const CITE_EVENT_REASONS = {
  INVITATION_CREEE: "Création de l'invitation",
  WHATSAPP_ENVOYE: "Invitation envoyée sur WhatsApp",
  WHATSAPP_MANUEL: "Invitation prête pour WhatsApp (envoi manuel)",
  WHATSAPP_ECHOUE: "Envoi WhatsApp échoué",
  REVOCATION: "QR révoqué par le résident",
  PROLONGATION: "Fenêtre prolongée d'1 heure",
  LOT_REVOCATION: "Lot d'événement révoqué",
  LOT_PROLONGATION: "Heure de fin du lot prolongée",
  LOT_AJOUT: "Invités ajoutés au lot",
  PERSONNEL_CREE: "Déclaration du personnel (carte QR créée)",
  PERSONNEL_SUSPENDU: "Accès du personnel suspendu",
  PERSONNEL_REACTIVE: "Accès du personnel réactivé",
  PERSONNEL_RETIRE: "Personnel retiré définitivement (carte révoquée)",
  CARTE_WHATSAPP: "Carte QR du personnel envoyée par WhatsApp",
  MEMBRE_AJOUTE: "Membre ajouté au logement",
  DEMO_SIMULATION: "Mode démo — scans simulés pour présentation",
} as const;
