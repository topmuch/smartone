// ─────────────────────────────────────────────────────────────
// SCHOOL — Données de démonstration réalistes (DIRECTEUR | SUPERADMIN).
// POST { orgId } → classes CP A/CE1 B/CM2 A, ~30 élèves/classe, 3 semaines
// d'historique, déclarations, tuteurs, cantine, bus, fériés préchargés.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { seedDemoEcole } from "@/core/demo-school";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  if (!orgId) return jsonError("orgId requis", 400);

  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { type: true } });
  if (!org) return jsonError("École introuvable", 404);
  if (org.type !== "SCHOOL") return jsonError("Cette école n'existe pas", 400);

  // Directeur de l'école ou SuperAdmin plateforme.
  if (user.role !== "SUPERADMIN") {
    const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
    if (err) return err;
  }

  const result = await seedDemoEcole(orgId, user.id);
  return jsonOk({ ok: true, ...result });
}
