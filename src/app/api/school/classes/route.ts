// ─────────────────────────────────────────────────────────────
// SCHOOL — Classes (Unite type CLASSE). DIRECTEUR uniquement.
// GET    ?orgId → classes + effectif (élèves ACTIF)
// POST   {orgId, name, niveau?} → création (sortieMode défaut TUTEUR_REQUIS)
// PATCH  {orgId, id, name?, details?} → renommage / config (sortieMode, niveau)
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { parseClasseDetails, parseHHMM } from "@/core/school";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const classes = await db.unite.findMany({
    where: { organisationId: orgId, type: "CLASSE", active: true },
    orderBy: { name: "asc" },
  });
  const counts = await db.eleve.groupBy({
    by: ["classeId"],
    where: { organisationId: orgId, statut: "ACTIF" },
    _count: { _all: true },
  });
  const countByClasse = new Map(counts.map((c) => [c.classeId, c._count._all]));

  return jsonOk({
    classes: classes.map((c) => {
      const details = parseClasseDetails(c.details);
      return {
        id: c.id,
        name: c.name,
        niveau: details.niveau ?? null,
        sortieMode: details.sortieMode ?? "TUTEUR_REQUIS",
        effectif: countByClasse.get(c.id) ?? 0,
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!orgId || !name) return jsonError("orgId et name requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const niveau = typeof body?.niveau === "string" && body.niveau.trim() ? body.niveau.trim() : null;
  const unite = await db.unite.create({
    data: {
      organisationId: orgId,
      type: "CLASSE",
      name,
      details: JSON.stringify({ niveau, sortieMode: "TUTEUR_REQUIS" }),
    },
  });
  return jsonOk({ classe: { id: unite.id, name: unite.name, niveau, sortieMode: "TUTEUR_REQUIS", effectif: 0 } }, 201);
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const id = typeof body?.id === "string" ? body.id : null;
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const classe = await db.unite.findUnique({ where: { id } });
  if (!classe || classe.organisationId !== orgId || classe.type !== "CLASSE") {
    return jsonError("Classe introuvable", 404);
  }

  const data: { name?: string; details?: string } = {};
  if (typeof body?.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (body?.details && typeof body.details === "object") {
    const current = parseClasseDetails(classe.details);
    const incoming = body.details as { niveau?: unknown; sortieMode?: unknown; horaires?: unknown };
    // Horaires spécifiques : préservés sauf s'ils sont explicitement fournis
    // (null → suppression de l'override ; {ouverture, fermeture} → override).
    let horaires = current.horaires ?? null;
    if ("horaires" in incoming) {
      const h = incoming.horaires as { ouverture?: unknown; fermeture?: unknown } | null;
      if (h && typeof h === "object") {
        const ouverture = typeof h.ouverture === "string" && parseHHMM(h.ouverture) !== null ? h.ouverture : null;
        const fermeture = typeof h.fermeture === "string" && parseHHMM(h.fermeture) !== null ? h.fermeture : null;
        horaires = ouverture && fermeture ? { ouverture, fermeture } : null;
      } else {
        horaires = null;
      }
    }
    const merged = {
      niveau: typeof incoming.niveau === "string" ? incoming.niveau : (current.niveau ?? null),
      sortieMode:
        incoming.sortieMode === "AUTONOME" || incoming.sortieMode === "TUTEUR_REQUIS"
          ? incoming.sortieMode
          : (current.sortieMode ?? "TUTEUR_REQUIS"),
      horaires,
    };
    data.details = JSON.stringify(merged);
  }
  const updated = await db.unite.update({ where: { id }, data });
  const details = parseClasseDetails(updated.details);
  return jsonOk({ classe: { id: updated.id, name: updated.name, niveau: details.niveau ?? null, sortieMode: details.sortieMode ?? "TUTEUR_REQUIS" } });
}
