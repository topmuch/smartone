// ─────────────────────────────────────────────────────────────
// SCHOOL — Déclaration d'absence (PARENT | DIRECTEUR).
// POST {orgId?, eleveId, date (YYYY-MM-DD), motif?}
// Parent : doit être tuteur de l'élève (Tuteur.userId = session).
// Directeur : doit diriger l'organisation de l'élève.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  const date = typeof body?.date === "string" ? body.date : null;
  const motif = typeof body?.motif === "string" && body.motif.trim() ? body.motif.trim() : null;
  if (!eleveId || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return jsonError("eleveId et date (YYYY-MM-DD) requis", 400);
  }

  const eleve = await db.eleve.findUnique({ where: { id: eleveId } });
  if (!eleve) return jsonError("Élève introuvable", 404);

  // Module « Prévenir l'école » — l'alerte critique non-arrivée reste active,
  // seul l'écran de déclaration parentale est filtré par le module.
  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "prevenir");
  if (moduleError) return moduleError;

  // Directeur de l'école de l'élève
  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: eleve.organisationId, userId: user.id } },
  });
  const isDirecteur = membre && membre.status === "ACTIVE" && membre.role === "DIRECTEUR";
  // … ou tuteur de cet élève
  const isTuteur = await db.tuteur.findFirst({ where: { eleveId, userId: user.id }, select: { id: true } });
  if (!isDirecteur && !isTuteur) {
    return jsonError("Accès refusé : vous n'êtes ni tuteur de cet élève ni directeur de l'école", 403);
  }

  const declaration = await db.declarationAbsence.upsert({
    where: { eleveId_date: { eleveId, date } },
    create: { eleveId, date, motif, declaredByUserId: user.id },
    update: { motif, declaredByUserId: user.id },
  });

  return jsonOk({
    declaration: {
      id: declaration.id,
      eleveId: declaration.eleveId,
      date: declaration.date,
      motif: declaration.motif,
    },
  });
}
