// ─────────────────────────────────────────────────────────────
// CORE — Logo de l'organisation (Smart Cité / Smart School / Smart Business).
// POST   { orgId, logo (dataURL) } → enregistre le logo.
// POST   { orgId, logo: null }     → retire le logo.
// Droits : responsable du produit (SYNDIC+MANAGER pour une résidence,
// DIRECTEUR pour une école, PATRON·MANAGER pour un commerce) ou SUPERADMIN.
// Le logo apparaît ensuite sur le scanner gardien, les dashboards école /
// parent / syndic / commerce et la carte QR publique.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

const LOGO_MAX_BYTES = 2 * 1024 * 1024; // taille dataURL

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const logo = typeof body?.logo === "string" ? body.logo : null;
  if (!orgId) return jsonError("orgId requis", 400);
  if (logo && !logo.startsWith("data:image/")) return jsonError("Format d'image non reconnu", 400);
  if (logo && logo.length > LOGO_MAX_BYTES) return jsonError("Logo trop volumineux (2 Mo maximum)", 400);

  // ── Smart Cité : la résidence (modèle Residence, pas Organisation) ──
  const residence = await db.residence.findUnique({ where: { id: orgId }, select: { id: true } });
  if (residence) {
    if (user.role !== "SUPERADMIN") {
      const autorise =
        (user.role === "MANAGER" && user.residenceId === orgId) ||
        (await db.user.findFirst({
          where: { id: user.id, residenceId: orgId, role: { in: ["MANAGER", "SYNDIC"] } },
          select: { id: true },
        }));
      if (!autorise) return jsonError("Accès réservé au syndic de cette résidence.", 403);
    }
    const updated = await db.residence.update({ where: { id: orgId }, data: { logo }, select: { logo: true } });
    return jsonOk({ ok: true, logo: updated.logo });
  }

  // ── Smart School / Smart Business : Organisation ──
  const org = await db.organisation.findUnique({ where: { id: orgId }, select: { id: true, type: true, name: true } });
  if (!org) return jsonError("Organisation introuvable", 404);

  if (user.role !== "SUPERADMIN") {
    const membre = await db.membreOrganisation.findUnique({
      where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
      select: { status: true, role: true },
    });
    const roles = org.type === "SCHOOL" ? ["DIRECTEUR"] : ["PATRON", "MANAGER"];
    if (!membre || membre.status !== "ACTIVE" || !roles.includes(membre.role)) {
      return jsonError("Accès réservé au responsable de cette organisation.", 403);
    }
  }

  const updated = await db.organisation.update({ where: { id: orgId }, data: { logo }, select: { logo: true } });
  return jsonOk({ ok: true, logo: updated.logo });
}
