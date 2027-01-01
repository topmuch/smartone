// ─────────────────────────────────────────────────────────────
// SCHOOL — Déclaration d'absence anticipée (« Prévenir l'école »).
// SOURCE DE VÉRITÉ UNIQUE : une ligne par jour (eleveId + date unique).
// École et parent lisent exactement la même table → même état au même moment.
//
// POST (JSON)  { orgId, eleveId, du, au?, motif, commentaire? } → déclare
//              chaque jour de la période (aujourd'hui, demain, ou du…au…),
//              lève toute alerte non-arrivée existante, notifie la direction,
//              journalise (DECLARATION).
// POST (multipart via /voix) { audio } → message vocal joint (≤ 2 min).
// DELETE (JSON){ eleveId, du, au? } → annulation : école notifiée, alerte
//              redevient possible (le jour n'est pas encore commencé).
// GET  ?orgId&eleveId? → mes déclarations (état : envoyée à / vue par l'école).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { journaliserEvenementCarte } from "@/core/cameleon";
import { MOTIFS_DECLARATION } from "@/core/school";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dayList(du: string, au: string): string[] {
  const days: string[] = [];
  const start = new Date(`${du}T00:00:00.000Z`).getTime();
  const end = new Date(`${au}T00:00:00.000Z`).getTime();
  for (let t = start; t <= end && days.length <= 60; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** Parent tuteur de l'élève ou directeur de son école ? */
async function peutDeclarer(eleveOrganisationId: string, eleveId: string, userId: string, role: string) {
  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: eleveOrganisationId, userId } },
  });
  const isDirecteur = Boolean(membre && membre.status === "ACTIVE" && membre.role === "DIRECTEUR");
  if (isDirecteur) return true;
  if (role === "SUPERADMIN") return true;
  const isTuteur = await db.tuteur.findFirst({ where: { eleveId, userId }, select: { id: true } });
  return Boolean(isTuteur);
}

/** Liste des jours DÉJÀ COMMENCÉS (Dakar) — annulation/modification interdites. */
function joursPasses(days: string[]): string[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return days.filter((d) => d < today);
}

/** Lève les alertes non-arrivée ouvertes pour un élève + jour (source de vérité). */
async function leverAlertesSiDeclaree(eleveId: string, date: string) {
  const alerte = await db.alerteNonArrive.findUnique({ where: { eleveId_date: { eleveId, date } } });
  if (alerte && alerte.statut === "OUVERTE") {
    await db.alerteNonArrive.update({
      where: { id: alerte.id },
      data: { statut: "JUSTIFIEE", resolvedAt: new Date() },
    });
  }
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const url = new URL(request.url);
  const orgId = url.searchParams.get("orgId");
  const eleveId = url.searchParams.get("eleveId");
  if (!orgId) return jsonError("orgId requis", 400);

  // Parent : uniquement SES enfants. Directeur : tous les élèves de l'école.
  const eleves = eleveId
    ? await db.eleve.findMany({ where: { id: eleveId, organisationId: orgId }, select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } } } })
    : (
        await db.tuteur.findMany({
          where: { userId: user.id, eleve: { organisationId: orgId } },
          select: { eleve: { select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } } } } },
        })
      ).map((t) => t.eleve);

  const ids = eleves.map((e) => e.id);
  const declarations = ids.length
    ? await db.declarationAbsence.findMany({
        where: { eleveId: { in: ids }, date: { gte: todayStr(-7) } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        include: { declaredBy: { select: { name: true } } },
      })
    : [];

  return jsonOk({
    eleves,
    declarations: declarations.map((d) => ({
      id: d.id,
      eleveId: d.eleveId,
      date: d.date,
      motif: d.motif,
      commentaire: d.commentaire,
      audioUrl: d.audioUrl,
      annulerCantine: d.annulerCantine,
      annulerBus: d.annulerBus,
      statut: d.statut,
      vueAt: d.vueAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
      declaredByName: d.declaredBy?.name ?? null,
      justificatifUrl: d.photoUrl ?? null,
    })),
  });
}

function todayStr(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  const du = typeof body?.du === "string" && DATE_RE.test(body.du) ? body.du : null;
  const au = typeof body?.au === "string" && DATE_RE.test(body.au) ? body.au : du;
  const motif = typeof body?.motif === "string" && body.motif ? body.motif : null;
  const commentaire = typeof body?.commentaire === "string" && body.commentaire.trim() ? body.commentaire.trim().slice(0, 500) : null;
  // Services suspendus pendant l'absence (interrupteurs du formulaire parent).
  const annulerCantine = body?.annulerCantine === true;
  const annulerBus = body?.annulerBus === true;
  if (!eleveId || !du || !au || !motif) return jsonError("eleveId, du, au et motif requis", 400);
  if (!MOTIFS_DECLARATION.includes(motif)) return jsonError("Motif invalide", 400);
  if (du > au) return jsonError("Période invalide (du après au)", 400);

  const eleve = await db.eleve.findUnique({ where: { id: eleveId } });
  if (!eleve) return jsonError("Élève introuvable", 404);

  // Module « Prévenir l'école » — l'alerte critique non-arrivée reste active,
  // seul l'écran de déclaration parentale est filtré par le module.
  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "prevenir");
  if (moduleError) return moduleError;

  const { error: err } = await requireMembre(eleve.organisationId, user.id, ["DIRECTEUR"], user.role);
  const isTuteur = await db.tuteur.findFirst({ where: { eleveId, userId: user.id }, select: { id: true } });
  if (err && !isTuteur && user.role !== "SUPERADMIN") {
    return jsonError("Accès refusé : vous n'êtes ni tuteur de cet élève ni directeur de l'école", 403);
  }

  const days = dayList(du, au);
  if (days.length === 0) return jsonError("Période vide", 400);
  const passes = joursPasses(days);
  if (passes.length > 0) {
    return jsonError(`Impossible de déclarer pour un jour passé ou déjà commencé (${passes[0]}). Annulez ou modifiez tant que la journée n'a pas commencé.`, 400);
  }

  const results: { date: string; id: string; createdAt: string }[] = [];
  for (const date of days) {
    const declaration = await db.declarationAbsence.upsert({
      where: { eleveId_date: { eleveId, date } },
      create: { eleveId, date, motif, commentaire, annulerCantine, annulerBus, declaredByUserId: user.id, statut: "ACTIVE" },
      update: { motif, commentaire, annulerCantine, annulerBus, declaredByUserId: user.id, statut: "ACTIVE", annuleAt: null },
    });
    results.push({ date, id: declaration.id, createdAt: declaration.createdAt.toISOString() });

    // Source de vérité immédiate : l'alerte existante est levée à l'instant même.
    await leverAlertesSiDeclaree(eleveId, date);

    await journaliserEvenementCarte({
      organisationId: eleve.organisationId,
      eleveId,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      direction: "DECLARATION",
      method: "PARENT_PWA",
    });
  }

  // Notification direction : déclaration + période + parent déclarant.
  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  const periodeLabel = days.length === 1 ? `le ${du}` : `du ${du} au ${au}`;
  const motifLabel = motifLabelOf(motif);
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: `${eleve.firstName} ${eleve.lastName} absent${eleve.sexe === "F" ? "e" : ""} ${periodeLabel}`,
      body: `Déclaration du parent ${user.name} à ${new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date())} — motif : ${motifLabel}${commentaire ? ` — ${commentaire}` : ""}.${annulerCantine ? " Cantine annulée pour la période (rien de facturé)." : ""}${annulerBus ? " Trajets de bus suspendus pour la période." : ""} Aucune alerte « non arrivé » ne sera déclenchée pour cette période.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ ok: true, declarations: results });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  const du = typeof body?.du === "string" && DATE_RE.test(body.du) ? body.du : null;
  const au = typeof body?.au === "string" && DATE_RE.test(body.au) ? body.au : du;
  if (!eleveId || !du || !au) return jsonError("eleveId, du et au requis", 400);

  const eleve = await db.eleve.findUnique({ where: { id: eleveId } });
  if (!eleve) return jsonError("Élève introuvable", 404);
  const { error: err } = await requireMembre(eleve.organisationId, user.id, ["DIRECTEUR"], user.role);
  const isTuteur = await db.tuteur.findFirst({ where: { eleveId, userId: user.id }, select: { id: true } });
  if (err && !isTuteur && user.role !== "SUPERADMIN") {
    return jsonError("Accès refusé", 403);
  }

  const days = dayList(du, au);
  const passes = joursPasses(days);
  if (passes.length > 0) {
    return jsonError("La journée a commencé : contactez l'école pour modifier la déclaration.", 400);
  }

  let annulees = 0;
  for (const date of days) {
    const declaration = await db.declarationAbsence.findUnique({ where: { eleveId_date: { eleveId, date } } });
    if (!declaration || declaration.statut === "ANNULEE") continue;
    await db.declarationAbsence.update({
      where: { id: declaration.id },
      data: { statut: "ANNULEE", annuleAt: new Date() },
    });
    annulees += 1;
    await journaliserEvenementCarte({
      organisationId: eleve.organisationId,
      eleveId,
      personName: `${eleve.firstName} ${eleve.lastName}`,
      direction: "DECLARATION_ANNULEE",
      method: "PARENT_PWA",
    });
  }

  // L'école est notifiée du changement.
  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0 && annulees > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: `Déclaration annulée — ${eleve.firstName} ${eleve.lastName}`,
      body: `Le parent ${user.name} a annulé sa déclaration d'absence (${annulees} jour${annulees > 1 ? "s" : ""}, ${du}${au !== du ? ` → ${au}` : ""}). ${eleve.firstName} est attendu${eleve.sexe === "F" ? "e" : ""} à nouveau.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ ok: true, annulees });
}

function motifLabelOf(motif: string): string {
  const labels: Record<string, string> = {
    MALADE: "Enfant malade",
    RDV_MEDICAL: "Rendez-vous médical",
    RAISON_FAMILIALE: "Raison familiale",
    EN_ROUTE: "En route / Retard",
    URGENCE: "Urgence",
    AUTRE: "Autre",
  };
  return labels[motif] ?? motif;
}
