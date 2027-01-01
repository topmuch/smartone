// ─────────────────────────────────────────────────────────────
// SCHOOL — Suivi des alertes « enfant non arrivé » (DIRECTEUR | ENSEIGNANT).
// GET ?orgId&date=YYYY-MM-DD? → alertes du jour avec statut :
//   OUVERTE   = absence non justifiée (à traiter, en rouge)
//   JUSTIFIEE = confirmée par le parent (malade / en route / urgence)
//   ARRIVEE   = l'élève a été scanné à l'entrée, alerte levée
// Le sweep tourne au chargement (détection automatique minute par minute).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { runSweep } from "@/lib/sweep";
import { libelleClasse, dakarDateStr, motifNonArriveLabel } from "@/core/school";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;

  const dateParam = params.get("date") ?? "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : dakarDateStr();

  // Détection automatique : crée les alertes du jour à l'heure limite et
  // lève celles résolues depuis (arrivée scannée / absence déclarée).
  await runSweep().catch(() => undefined);

  const alertes = await db.alerteNonArrive.findMany({
    where: { organisationId: orgId, date },
    include: {
      eleve: {
        select: { firstName: true, lastName: true, photoUrl: true, classe: { select: { name: true } } },
      },
    },
    orderBy: [{ triggeredAt: "asc" }],
  });

  const compteurs = { ouvertes: 0, justifiees: 0, arrivees: 0 };
  for (const a of alertes) {
    if (a.statut === "OUVERTE") compteurs.ouvertes++;
    else if (a.statut === "JUSTIFIEE") compteurs.justifiees++;
    else if (a.statut === "ARRIVEE") compteurs.arrivees++;
  }

  return jsonOk({
    date,
    compteurs,
    alertes: alertes.map((a) => ({
      id: a.id,
      eleveId: a.eleveId,
      firstName: a.eleve.firstName,
      lastName: a.eleve.lastName,
      photoUrl: a.eleve.photoUrl,
      classeName: libelleClasse(a.eleve.classe.name),
      statut: a.statut,
      motif: a.motif,
      motifLabel: motifNonArriveLabel(a.motif),
      note: a.note,
      justifAudioUrl: a.justifAudioUrl,
      triggeredAt: a.triggeredAt.toISOString(),
      resolvedAt: a.resolvedAt?.toISOString() ?? null,
    })),
  });
}
