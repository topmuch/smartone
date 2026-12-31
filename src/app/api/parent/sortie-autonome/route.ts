// ─────────────────────────────────────────────────────────────
// SCHOOL — Sortie autonome d'un élève. PARENT uniquement.
// POST { eleveId, active: boolean }
// Verrouillage « Sortie autonome » : pour les élèves plus âgés
// (collège / lycée), seuls les PARENTS autorisent leur enfant à sortir
// seul. Sans cette autorisation, la sortie sans adulte autorisé est
// bloquée à l'écran du gardien (attente d'un tuteur obligatoire).
// La direction voit l'état mais ne peut pas le modifier.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyOrgMembers } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  if (!eleveId) return jsonError("eleveId requis", 400);
  const active = body?.active === true;

  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    include: { classe: { select: { name: true } } },
  });
  if (!eleve) return jsonError("Élève introuvable", 404);
  // Module « Sortie autonome ».
  const moduleError = await requireModule(organisationOrgKey(eleve.organisationId), "sortie_autonome");
  if (moduleError) return moduleError;


  // Seul un parent (tuteur lié à ce compte) peut activer ou désactiver.
  const lien = await db.tuteur.findFirst({
    where: { eleveId: eleve.id, userId: user.id },
    select: { id: true, name: true },
  });
  if (!lien) return jsonError("Accès refusé : seule une personne autorisée (tuteur) peut modifier la sortie autonome", 403);

  const updated = await db.eleve.update({
    where: { id: eleve.id },
    data: { sortieAutonome: active },
    select: { id: true, sortieAutonome: true, firstName: true, lastName: true },
  });

  await notifyOrgMembers(eleve.organisationId, {
    roles: ["DIRECTEUR"],
    title: active ? "Sortie autonome autorisée par le parent" : "Sortie autonome désactivée par le parent",
    body: `${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) — ${lien.name} a ${active ? "activé" : "désactivé"} la sortie autonome depuis l'application parent.`,
    type: "INFO",
  }).catch(() => undefined);

  return jsonOk({ eleve: updated });
}
