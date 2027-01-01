// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Alertes « enfant non arrivé » de MES enfants.
// GET  ?orgId? → alertes du jour (ouvertes + déjà traitées) pour les enfants
//                dont je suis tuteur (Tuteur.userId = session).
// POST { alerteId, motif: MALADE|EN_ROUTE|URGENCE, note? } → confirmation en
//      un clic depuis le dashboard parent : l'alerte passe JUSTIFIEE, une
//      déclaration d'absence est enregistrée et la direction est notifiée.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { membreUserIdsOfOrg } from "@/core/org";
import { notifyUsers } from "@/lib/notify";
import { libelleClasse, dakarDateStr,
  MOTIFS_NON_ARRIVE,
  motifNonArriveLabel,
  type MotifNonArrive, } from "@/core/school";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgIdFilter = new URL(request.url).searchParams.get("orgId");
  const today = dakarDateStr();

  const liens = await db.tuteur.findMany({
    where: { userId: user.id },
    include: {
      eleve: {
        include: { classe: { select: { name: true } }, organisation: { select: { id: true, name: true } } },
      },
    },
  });
  const enfants = liens.map((l) => l.eleve).filter((e) => !orgIdFilter || e.organisationId === orgIdFilter);
  const childIds = [...new Set(enfants.map((e) => e.id))];
  if (childIds.length === 0) return jsonOk({ date: today, alertes: [] });

  const alertes = await db.alerteNonArrive.findMany({
    where: { eleveId: { in: childIds }, date: today },
    orderBy: [{ statut: "desc" }, { triggeredAt: "asc" }], // OUVERTE d'abord
  });
  const eleveById = new Map(enfants.map((e) => [e.id, e]));

  return jsonOk({
    date: today,
    alertes: alertes.map((a) => {
      const e = eleveById.get(a.eleveId)!;
      return {
        id: a.id,
        eleveId: a.eleveId,
        firstName: e.firstName,
        lastName: e.lastName,
        classeName: libelleClasse(e.classe.name),
        organisationId: e.organisationId,
        organisationName: e.organisation.name,
        statut: a.statut,
        motif: a.motif,
        motifLabel: motifNonArriveLabel(a.motif),
        note: a.note,
        justifAudioUrl: a.justifAudioUrl,
        triggeredAt: a.triggeredAt.toISOString(),
        resolvedAt: a.resolvedAt?.toISOString() ?? null,
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const alerteId = typeof body?.alerteId === "string" ? body.alerteId : null;
  const motif = typeof body?.motif === "string" ? (body.motif as MotifNonArrive) : null;
  const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 300) : null;
  if (!alerteId || !motif || !(motif in MOTIFS_NON_ARRIVE)) {
    return jsonError("alerteId et motif (MALADE | EN_ROUTE | URGENCE) requis", 400);
  }

  const alerte = await db.alerteNonArrive.findUnique({
    where: { id: alerteId },
    include: { eleve: { include: { organisation: { select: { id: true, name: true } } } } },
  });
  if (!alerte) return jsonError("Alerte introuvable", 404);

  // Un seul clic par alerte : le parent doit être tuteur de l'élève concerné.
  const lien = await db.tuteur.findFirst({
    where: { eleveId: alerte.eleveId, userId: user.id },
    select: { id: true, name: true },
  });
  if (!lien) return jsonError("Accès refusé : vous n'êtes pas tuteur de cet élève", 403);
  if (alerte.statut !== "OUVERTE") {
    return jsonError("Cette alerte a déjà été traitée", 409);
  }

  const motifLabel = MOTIFS_NON_ARRIVE[motif];
  const declarationMotif = note ? `${motifLabel} — ${note}` : motifLabel;

  // 1) Alerte → JUSTIFIEE (un clic, horodaté)
  const updated = await db.alerteNonArrive.update({
    where: { id: alerte.id },
    data: {
      statut: "JUSTIFIEE",
      motif,
      note,
      resolvedAt: new Date(),
      resolvedByUserId: user.id,
    },
  });

  // 2) Déclaration d'absence officielle (le journal et le sweep en tiennent compte)
  await db.declarationAbsence.upsert({
    where: { eleveId_date: { eleveId: alerte.eleveId, date: alerte.date } },
    create: {
      eleveId: alerte.eleveId,
      date: alerte.date,
      motif: declarationMotif,
      declaredByUserId: user.id,
    },
    update: { motif: declarationMotif, declaredByUserId: user.id },
  });

  // 3) La direction est informée immédiatement
  const directeurIds = await membreUserIdsOfOrg(alerte.organisationId, ["DIRECTEUR"]);
  if (directeurIds.length > 0) {
    await notifyUsers({
      userIds: directeurIds,
      title: `Absence justifiée : ${alerte.eleve.firstName} ${alerte.eleve.lastName}`,
      body: `${alerte.eleve.organisation.name} — ${lien.name} a confirmé depuis son espace parent : « ${declarationMotif} » (alerte du ${alerte.date}).`,
      type: "CHILD_HOME",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({
    alerte: {
      id: updated.id,
      statut: updated.statut,
      motif: updated.motif,
      motifLabel,
      note: updated.note,
      resolvedAt: updated.resolvedAt?.toISOString() ?? null,
    },
  });
}
