// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Onglet Cantine : abonnement de l'enfant + passages de la
// semaine (scans CANTINE du journal). Rien un jour de fermeture.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireModule, organisationOrgKey } from "@/core/modules";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const eleveId = new URL(request.url).searchParams.get("eleveId");
  if (!eleveId) return jsonError("eleveId requis", 400);
  const lien = await db.tuteur.findFirst({
    where: { eleveId, userId: user.id },
    include: { eleve: { select: { id: true, firstName: true, organisationId: true } } },
  });
  if (!lien) return jsonError("Accès réservé au tuteur de cet élève", 403);
  const moduleError = await requireModule(organisationOrgKey(lien.eleve.organisationId), "cantine");
  if (moduleError) return moduleError;

  const abonnements = await db.abonnementCantine.findMany({
    where: { eleveId, statut: "ACTIVE" },
    orderBy: { createdAt: "desc" },
  });

  const depuis = new Date(Date.now() - 7 * 86_400_000);
  const scans = await db.scans.findMany({
    where: { sujetType: "ELEVE", sujetId: eleveId, direction: "CANTINE", result: "ACCEPTED", serverTime: { gte: depuis } },
    select: { serverTime: true },
    orderBy: { serverTime: "desc" },
    take: 20,
  });

  const fmt = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  return jsonOk({
    abonnements: abonnements.map((a) => ({ id: a.id, type: a.type, mois: a.mois, statut: a.statut })),
    passages: scans.map((s) => ({ at: s.serverTime.toISOString(), label: fmt.format(s.serverTime) })),
  });
}
