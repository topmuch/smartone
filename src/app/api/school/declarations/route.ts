// ─────────────────────────────────────────────────────────────
// SCHOOL — Boîte de réception des déclarations (DIRECTEUR | ENSEIGNANT).
// GET  ?orgId → déclarations du jour et des jours à venir (enfant, classe,
//              motif, dates, parent déclarant, heure, vocal, état vu).
//              Compteur de déclarations NON VUES (badge onglet).
// POST { declarationId, action: "vue" } → « Marquer comme vu » : accusé de
//              réception horodaté envoyé au parent + journal (DECLARATION_VUE).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { journaliserEvenementCarte } from "@/core/cameleon";
import { MOTIFS_DECLARATION_LABELS, libelleClasse } from "@/core/school";

function dakarToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Dakar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;
  const moduleError = await requireModule(organisationOrgKey(orgId), "prevenir");
  if (moduleError) return moduleError;

  const today = dakarToday();
  const declarations = await db.declarationAbsence.findMany({
    where: { eleve: { organisationId: orgId }, date: { gte: today }, statut: "ACTIVE" },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    include: {
      eleve: { select: { id: true, firstName: true, lastName: true, sexe: true, photoUrl: true, classe: { select: { name: true } } } },
      declaredBy: { select: { name: true } },
    },
  });

  // Compteur « non vues » : déclarations du jour (et passées non vues) sans accusé.
  const nonVues = declarations.filter((d) => d.date <= today && !d.vueAt).length;

  return jsonOk({
    nonVues,
    declarations: declarations.map((d) => ({
      id: d.id,
      eleveId: d.eleve.id,
      eleveName: `${d.eleve.firstName} ${d.eleve.lastName}`,
      sexe: d.eleve.sexe,
      photoUrl: d.eleve.photoUrl,
      classeName: libelleClasse(d.eleve.classe.name),
      date: d.date,
      motif: d.motif,
      motifLabel: d.motif ? (MOTIFS_DECLARATION_LABELS as Record<string, string>)[d.motif] ?? d.motif : null,
      commentaire: d.commentaire,
      audioUrl: d.audioUrl,
      justificatifUrl: d.photoUrl ?? null,
      declaredByName: d.declaredBy?.name ?? "Parent",
      createdAt: d.createdAt.toISOString(),
      vueAt: d.vueAt?.toISOString() ?? null,
    })),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const declarationId = typeof body?.declarationId === "string" ? body.declarationId : null;
  if (!declarationId) return jsonError("declarationId requis", 400);

  const declaration = await db.declarationAbsence.findUnique({
    where: { id: declarationId },
    include: {
      eleve: { select: { id: true, firstName: true, lastName: true, organisationId: true, classe: { select: { name: true } } } },
    },
  });
  if (!declaration) return jsonError("Déclaration introuvable", 404);
  const { error: err } = await requireMembre(declaration.eleve.organisationId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;

  const vueAt = new Date();
  await db.declarationAbsence.update({
    where: { id: declarationId },
    data: { vueAt, vueByUserId: user.id },
  });

  await journaliserEvenementCarte({
    organisationId: declaration.eleve.organisationId,
    eleveId: declaration.eleve.id,
    personName: `${declaration.eleve.firstName} ${declaration.eleve.lastName}`,
    direction: "DECLARATION_VUE",
    method: "ECOLE",
  });

  // Accusé de réception au parent : « Vue par l'école à HH:MM ».
  const tuteurs = await db.tuteur.findMany({
    where: { eleveId: declaration.eleve.id, userId: { not: null } },
    select: { userId: true },
  });
  const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(vueAt);
  if (tuteurs.length > 0) {
    await notifyUsers({
      userIds: tuteurs.map((t) => t.userId as string),
      title: `Déclaration de ${declaration.eleve.firstName} vue par l'école`,
      body: `L'école a pris connaissance de la déclaration d'absence (${declaration.date}) à ${heure}. Aucune alerte « non arrivé » ne sera déclenchée pour ce jour.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ ok: true, vueAt: vueAt.toISOString(), vueAtLabel: heure });
}
