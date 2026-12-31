import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../../access";
import { requireResidentModule } from "@/core/modules";

/**
 * PATCH /api/app/community/groups/[id] — rejoindre / quitter un groupe.
 * Body : { leave?: boolean }
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "communaute");
  if (moduleError) return moduleError;
  const { id } = await params;

  let body: { leave?: boolean } = {};
  try {
    body = await request.json();
  } catch {
    // corps optionnel
  }

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const groupe = await db.groupe.findUnique({ where: { id } });
  if (!groupe || groupe.residenceId !== membership.logement.residenceId) {
    return jsonError("Groupe introuvable dans votre résidence.", 404);
  }

  const existing = await db.groupeMembre.findUnique({
    where: { groupId_userId: { groupId: id, userId: user.id } },
  });

  if (body.leave) {
    if (!existing) return jsonError("Vous n'êtes pas membre de ce groupe.", 400);
    if (existing.role === "ADMIN" && groupe.createdBy === user.id) {
      // Le créateur qui quitte transfère l'admin à un autre membre si possible
      const other = await db.groupeMembre.findFirst({ where: { groupId: id, userId: { not: user.id } }, orderBy: { createdAt: "asc" } });
      await db.groupeMembre.delete({ where: { id: existing.id } });
      if (other) {
        await db.groupeMembre.update({ where: { id: other.id }, data: { role: "ADMIN" } });
        await db.groupe.update({ where: { id }, data: { createdBy: other.userId } });
      } else {
        await db.groupe.delete({ where: { id } });
        return jsonOk({ ok: true, joined: false, deleted: true });
      }
    } else {
      await db.groupeMembre.delete({ where: { id: existing.id } });
    }
    return jsonOk({ ok: true, joined: false });
  }

  if (existing) return jsonOk({ ok: true, joined: true, alreadyMember: true });

  await db.groupeMembre.create({ data: { groupId: id, userId: user.id, role: "MEMBRE" } });
  return jsonOk({ ok: true, joined: true }, 201);
}
