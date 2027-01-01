// ─────────────────────────────────────────────────────────────
// PARENT — Annonces actives de l'école de MES enfants.
// GET ?orgId? → annonces des 30 derniers jours (les plus récentes
// d'abord), diffusées automatiquement sur le dashboard à la connexion :
// bandeau texte, image ou message vocal (enregistré ou synthèse vocale).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";

const JOURS_ACTIFS = 30;

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgIdFilter = new URL(request.url).searchParams.get("orgId");

  const liens = await db.tuteur.findMany({
    where: { userId: user.id },
    select: { eleve: { select: { organisationId: true } } },
  });
  const orgIds = [...new Set(liens.map((l) => l.eleve.organisationId))];
  const orgId = orgIdFilter && orgIds.includes(orgIdFilter) ? orgIdFilter : (orgIds[0] ?? null);
  if (!orgId) return jsonOk({ annonces: [] });

  const depuis = new Date(Date.now() - JOURS_ACTIFS * 24 * 60 * 60 * 1000);
  const annonces = await db.annonceEcole.findMany({
    where: { organisationId: orgId, createdAt: { gte: depuis } },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return jsonOk({
    annonces: annonces.map((a) => ({
      id: a.id,
      type: a.type,
      titre: a.titre,
      texte: a.texte,
      imageUrl: a.imageUrl,
      audioUrl: a.audioUrl,
      durationSec: a.durationSec,
      syntheseVocale: a.syntheseVocale,
      createdByName: a.createdByName,
      createdAt: a.createdAt.toISOString(),
    })),
  });
}
