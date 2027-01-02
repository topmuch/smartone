// ─────────────────────────────────────────────────────────────
// SCHOOL — Sorties scolaires.
// GET   ?orgId → liste : l'ENSEIGNANT ne voit que les sorties de SES
//        classes, le DIRECTEUR voit toutes les sorties de l'école.
//        Chaque ligne : statut EFFECTIF calculé (à venir, départ à
//        confirmer, en cours, terminée…), participants, heures prévues
//        et réelles.
// POST  { orgId, classeId, eleveIds[], lieu, date, depart, retour,
//         phone, whatsapp } — ENSEIGNANT uniquement, pour SES classes :
//        il est automatiquement l'enseignant responsable (nom et numéro
//        repris de sa fiche, modifiables pour cette sortie).
// PATCH { orgId, sortieId, action }
//   depart    → « Départ effectué » : EN_COURS + notification aux parents
//               de chaque participant (espace parent + WhatsApp)
//   prolonger → « Prolonger de 30 minutes » : repousse le retour prévu,
//               répétable, notifie les parents de la nouvelle heure
//   retour    → « Retour effectué » : TERMINEE + notification aux parents
//   annuler   → « Annuler la sortie » avant le départ (ENSEIGNANT
//               responsable ou DIRECTEUR)
// Aucune notification aux parents sans confirmation du départ.
// Journalisé dans ActionLog (visible dans l'onglet Logs).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { runSweep } from "@/lib/sweep";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { normalizePhone } from "@/lib/utils";
import { logAction } from "@/core/school-accounts";
import {
  classesDeEnseignant,
  finEffectiveMin,
  messageDepart,
  messageProlongation,
  messageRetour,
  notifierParentsSortie,
  statutEffectifSortie,
  type SortieStatutEffectif,
} from "@/core/sorties";
import { dakarDateStr, minutesToHHMM, parseHHMM } from "@/core/time-dakar";

type SortieRow = {
  id: string;
  lieu: string;
  date: string;
  departMin: number;
  retourPrevuMin: number;
  prolongationMin: number;
  statut: string;
  departReelAt: Date | null;
  retourReelAt: Date | null;
  classeNom: string;
  enseignantNom: string;
  enseignantPhone: string;
  enseignantWhatsapp: string;
  participants: { id: string; elevePrenom: string; eleveNom: string; eleveClasse: string }[];
};

/** Liste — filtrée selon le rôle : enseignant → ses classes seulement. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  // Planificateur (rappel « confirmez le départ » des sorties…) — throttlé 1/min.
  if (!orgId) return jsonError("orgId requis", 400);
  void runSweep().catch(() => undefined);
  const membre = await requireMembre(orgId, user.id, ["ENSEIGNANT", "DIRECTEUR"], user.role);
  if (membre.error) return membre.error;

  const where = { organisationId: orgId, ...(membre.membre.role === "ENSEIGNANT" ? { classeId: { in: classesDeEnseignant(membre.membre.meta) } } : {}) };
  const sorties = await db.sortieScolaire.findMany({
    where,
    orderBy: [{ date: "desc" }, { departMin: "desc" }],
    include: { participants: { orderBy: { eleveNom: "asc" } } },
  });

  // Classes de l'enseignant + leurs élèves : pour le formulaire « Nouvelle
  // sortie » (le directeur ne crée pas — il voit et pilote uniquement).
  let mesClasses: { id: string; name: string; eleves: { id: string; prenom: string; nom: string }[] }[] = [];
  if (membre.membre.role === "ENSEIGNANT") {
    const classeIds = classesDeEnseignant(membre.membre.meta);
    if (classeIds.length > 0) {
      const classes = await db.unite.findMany({
        where: { id: { in: classeIds }, organisationId: orgId, type: "CLASSE", active: true },
        select: { id: true, name: true },
      });
      const eleves = await db.eleve.findMany({
        where: { organisationId: orgId, classeId: { in: classes.map((c) => c.id) }, statut: "ACTIF" },
        select: { id: true, firstName: true, lastName: true, classeId: true },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      });
      mesClasses = classes.map((c) => ({
        id: c.id,
        name: c.name,
        eleves: eleves.filter((e) => e.classeId === c.id).map((e) => ({ id: e.id, prenom: e.firstName, nom: e.lastName })),
      }));
    }
  }

  return jsonOk({
    role: membre.membre.role,
    enseignant: { nom: user.name, phone: user.phone },
    mesClasses,
    sorties: sorties.map((s) => ({
      id: s.id,
      lieu: s.lieu,
      date: s.date,
      classeId: s.classeId,
      classeNom: s.classeNom,
      enseignantNom: s.enseignantNom,
      enseignantPhone: s.enseignantPhone,
      enseignantWhatsapp: s.enseignantWhatsapp,
      depart: minutesToHHMM(s.departMin),
      retourPrevu: minutesToHHMM(s.retourPrevuMin),
      retourEffectif: minutesToHHMM(finEffectiveMin(s)),
      prolongationMin: s.prolongationMin,
      statut: s.statut,
      statutEffectif: statutEffectifSortie(s),
      departReel: s.departReelAt?.toISOString() ?? null,
      retourReel: s.retourReelAt?.toISOString() ?? null,
      participants: s.participants.map((p) => ({
        id: p.id,
        prenom: p.elevePrenom,
        nom: p.eleveNom,
        classe: p.eleveClasse,
      })),
    })),
  });
}

/** Création — ENSEIGNANT uniquement, pour ses classes uniquement. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = (await request.json().catch(() => null)) as {
    orgId?: string;
    classeId?: string;
    eleveIds?: string[];
    lieu?: string;
    date?: string;
    depart?: string;
    retour?: string;
    phone?: string;
    whatsapp?: string;
  } | null;
  const orgId = body?.orgId ?? null;
  if (!orgId) return jsonError("orgId requis", 400);

  const membre = await requireMembre(orgId, user.id, ["ENSEIGNANT"], user.role);
  if (membre.error) return membre.error;

  const lieu = body?.lieu?.trim() ?? "";
  if (!lieu) return jsonError("Le lieu de la sortie est requis.");
  if (lieu.length > 120) return jsonError("Le lieu est trop long (120 caractères max).");

  const date = body?.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  if (!date) return jsonError("Date invalide.");
  if (date < dakarDateStr()) return jsonError("La date ne peut pas être dans le passé.");

  const depart = parseHHMM(body?.depart ?? "");
  const retour = parseHHMM(body?.retour ?? "");
  if (depart === null) return jsonError("Heure de départ invalide.");
  if (retour === null) return jsonError("Heure de retour invalide.");
  if (retour <= depart) return jsonError("L'heure de retour doit être après l'heure de départ.");

  // Numéro de l'enseignant pour CETTE sortie : prérempli depuis sa fiche,
  // modifiable — jamais vide (c'est le contact d'urgence de la fiche QR).
  const phone = normalizePhone(body?.phone ?? user.phone);
  if (!phone || phone.replace(/\D/g, "").length < 9) return jsonError("Numéro de téléphone de l'enseignant invalide.");
  const whatsapp = body?.whatsapp?.trim() ? normalizePhone(body.whatsapp) : phone;

  // Classe : uniquement une classe rattachée à cet enseignant.
  const classeId = body?.classeId ?? "";
  const mesClasses = classesDeEnseignant(membre.membre.meta);
  if (!mesClasses.includes(classeId)) return jsonError("Vous ne pouvez créer une sortie que pour vos classes.");
  const classe = await db.unite.findUnique({ where: { id: classeId } });
  if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") {
    return jsonError("Classe introuvable.", 404);
  }

  // Élèves participants : au moins un, tous de la classe choisie.
  const eleveIds = [...new Set((body?.eleveIds ?? []).filter(Boolean))];
  if (eleveIds.length === 0) return jsonError("Cochez au moins un élève participant.");
  const eleves = await db.eleve.findMany({
    where: { id: { in: eleveIds }, organisationId: orgId, classeId, statut: "ACTIF" },
    select: { id: true, firstName: true, lastName: true, sexe: true },
  });
  if (eleves.length === 0) return jsonError("Aucun élève valide pour cette classe.");

  const created = await db.sortieScolaire.create({
    data: {
      organisationId: orgId,
      classeId,
      classeNom: classe.name,
      enseignantUserId: user.id,
      enseignantNom: user.name,
      enseignantPhone: phone,
      enseignantWhatsapp: whatsapp ?? phone,
      lieu,
      date,
      departMin: depart,
      retourPrevuMin: retour,
      statut: "PLANIFIEE",
      participants: {
        create: eleves.map((e) => ({
          eleveId: e.id,
          elevePrenom: e.firstName,
          eleveNom: e.lastName,
          eleveSexe: e.sexe,
          eleveClasse: classe.name,
        })),
      },
    },
    include: { participants: true },
  });

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true } });
  await logAction({
    actorId: user.id,
    actorName: user.name,
    action: "SORTIE_CREATION",
    targetUser: classe.name,
    orgId,
    orgName: org?.name ?? null,
    detail: { lieu, date, depart: minutesToHHMM(depart), retour: minutesToHHMM(retour), eleves: eleves.length },
  });

  return jsonOk({ ok: true, id: created.id }, 201);
}

/** Actions sur une sortie — l'enseignant responsable agit sur ses sorties,
 *  le directeur agit sur toutes les sorties de son école. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = (await request.json().catch(() => null)) as {
    orgId?: string;
    sortieId?: string;
    action?: string;
  } | null;
  const orgId = body?.orgId ?? null;
  const sortieId = body?.sortieId ?? null;
  const action = body?.action ?? "";
  if (!orgId || !sortieId) return jsonError("orgId et sortieId requis", 400);
  if (!["depart", "retour", "prolonger", "annuler"].includes(action)) return jsonError("Action inconnue.", 400);

  const membre = await requireMembre(orgId, user.id, ["ENSEIGNANT", "DIRECTEUR"], user.role);
  if (membre.error) return membre.error;
  const isDirecteur = membre.membre.role === "DIRECTEUR";

  const sortie = await db.sortieScolaire.findUnique({ where: { id: sortieId }, include: { participants: true } });
  if (!sortie || sortie.organisationId !== orgId) return jsonError("Sortie introuvable.", 404);
  if (!isDirecteur) {
    const mesClasses = classesDeEnseignant(membre.membre.meta);
    if (!mesClasses.includes(sortie.classeId)) {
      return jsonError("Cette sortie ne concerne pas vos classes.", 403);
    }
  }

  const statut = statutEffectifSortie(sortie);
  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { name: true } });

  // ── Départ effectué : EN_COURS + notification aux parents. ──
  if (action === "depart") {
    if (sortie.statut !== "PLANIFIEE") return jsonError("Le départ de cette sortie a déjà été confirmé.", 409);
    await db.sortieScolaire.update({
      where: { id: sortieId },
      data: { statut: "EN_COURS", departReelAt: new Date() },
    });
    const retourLabel = minutesToHHMM(finEffectiveMin(sortie));
    await notifierParentsSortie(
      sortieId,
      (p) => `${p.prenom} est en sortie scolaire`,
      (p) => messageDepart(p, sortie, retourLabel)
    ).catch(() => undefined);
    await logAction({
      actorId: user.id, actorName: user.name, action: "SORTIE_DEPART",
      targetUser: sortie.lieu, orgId, orgName: org?.name ?? null,
      detail: { classe: sortie.classeNom, participants: sortie.participants.length, retour: retourLabel },
    });
    return jsonOk({ ok: true, statut: "EN_COURS" });
  }

  // ── Prolonger de 30 minutes : repousse le retour, répétable. ──
  if (action === "prolonger") {
    if (statut !== "EN_COURS") return jsonError("Seule une sortie en cours peut être prolongée.", 409);
    const prolongationMin = sortie.prolongationMin + 30;
    await db.sortieScolaire.update({ where: { id: sortieId }, data: { prolongationMin } });
    const retourLabel = minutesToHHMM(sortie.retourPrevuMin + prolongationMin);
    await notifierParentsSortie(
      sortieId,
      (p) => `Sortie de ${p.prenom} prolongée`,
      (p) => messageProlongation(p, sortie, retourLabel)
    ).catch(() => undefined);
    await logAction({
      actorId: user.id, actorName: user.name, action: "SORTIE_PROLONGATION",
      targetUser: sortie.lieu, orgId, orgName: org?.name ?? null,
      detail: { classe: sortie.classeNom, retour: retourLabel },
    });
    return jsonOk({ ok: true, prolongationMin, retourEffectif: retourLabel });
  }

  // ── Retour effectué : TERMINEE + notification aux parents. ──
  if (action === "retour") {
    if (sortie.statut !== "EN_COURS") return jsonError("Cette sortie n'est pas en cours.", 409);
    await db.sortieScolaire.update({
      where: { id: sortieId },
      data: { statut: "TERMINEE", retourReelAt: new Date() },
    });
    await notifierParentsSortie(
      sortieId,
      (p) => `${p.prenom} est rentré de la sortie`,
      (p) => messageRetour(p, sortie)
    ).catch(() => undefined);
    await logAction({
      actorId: user.id, actorName: user.name, action: "SORTIE_RETOUR",
      targetUser: sortie.lieu, orgId, orgName: org?.name ?? null,
      detail: { classe: sortie.classeNom, participants: sortie.participants.length },
    });
    return jsonOk({ ok: true, statut: "TERMINEE" });
  }

  // ── Annuler : avant le départ uniquement (enseignant ou directeur). ──
  if (sortie.statut !== "PLANIFIEE") return jsonError("Une sortie déjà partie ne peut plus être annulée — utilisez « Retour effectué ».", 409);
  await db.sortieScolaire.update({ where: { id: sortieId }, data: { statut: "ANNULEE" } });
  await logAction({
    actorId: user.id, actorName: user.name, action: "SORTIE_ANNULATION",
    targetUser: sortie.lieu, orgId, orgName: org?.name ?? null,
    detail: { classe: sortie.classeNom, participants: sortie.participants.length },
  });
  return jsonOk({ ok: true, statut: "ANNULEE" });
}
