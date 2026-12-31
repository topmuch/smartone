import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { notifyUsers, allUserIdsOfResidence } from "@/lib/notify";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/community/groups — créer un groupe par centre d'intérêt
 * { name, theme, description? } — le créateur devient ADMIN et membre.
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;

  let body: { name?: string; theme?: string; description?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const name = body.name?.trim();
  if (!name || name.length < 3) return jsonError("Nom du groupe requis (3 caractères minimum).");

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const groupe = await db.groupe.create({
    data: {
      residenceId: membership.logement.residenceId,
      name,
      theme: body.theme ?? "AUTRE",
      description: body.description?.trim() || null,
      createdBy: user.id,
    },
  });
  await db.groupeMembre.create({
    data: { groupId: groupe.id, userId: user.id, role: "ADMIN" },
  });

  await notifyUsers({
    userIds: (await allUserIdsOfResidence(membership.logement.residenceId)).filter((id) => id !== user.id),
    title: `Nouveau groupe : ${name}`,
    body: `${user.name} a créé le groupe « ${name} ». Rejoignez-le dans l'onglet Communauté → Groupes.`,
    type: "COMMUNITY",
  });

  return jsonOk({ ok: true, id: groupe.id }, 201);
}
