// ─────────────────────────────────────────────────────────────
// Smart Business — Jours d'indisponibilité déclarés par le patron
// (Permission / Congé / Maladie / Jour férié).
// GET    ?orgId[&employeId][&du][&au] — liste — PATRON|MANAGER
// POST   ?orgId { employeId, date, type, note? } — déclarer (upsert) — PATRON|MANAGER
// DELETE ?orgId&id= — annuler la déclaration — PATRON|MANAGER
// Effet : ce jour-là, aucune alerte d'absence et AUCUNE retenue sur la paie.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { LABELS_INDISPONIBILITE, TYPES_INDISPONIBILITE } from "@/core/business";
import { requireModule, organisationOrgKey } from "@/core/modules";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function orgIdFrom(request: Request): string | null {
  return new URL(request.url).searchParams.get("orgId");
}

/** GET ?orgId[&employeId][&du][&au] — déclarations triées du plus récent au plus ancien. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "conges");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const params = new URL(request.url).searchParams;
  const employeId = params.get("employeId");
  const du = params.get("du");
  const au = params.get("au");

  const rows = await db.indisponibiliteEmploye.findMany({
    where: {
      employe: { organisationId: orgId },
      ...(employeId ? { employeId } : {}),
      ...(du && au ? { date: { gte: du, lte: au } } : du ? { date: { gte: du } } : au ? { date: { lte: au } } : {}),
    },
    include: { employe: { include: { user: { select: { name: true } } } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 500,
  });

  return jsonOk({
    indisponibilites: rows.map((r) => ({
      id: r.id,
      employeId: r.employeId,
      employeName: r.employe.user.name,
      date: r.date,
      type: r.type,
      typeLabel: LABELS_INDISPONIBILITE[r.type] ?? r.type,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

/** POST ?orgId { employeId, date: "YYYY-MM-DD", type, note? } — déclare (ou remplace) le jour autorisé. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "conges");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const body = await request.json().catch(() => null);
  if (typeof body?.employeId !== "string") return jsonError("employeId requis", 400);
  if (typeof body?.date !== "string" || !DATE_RE.test(body.date)) {
    return jsonError("Date invalide (YYYY-MM-DD attendu)", 400);
  }
  const type = typeof body?.type === "string" && (TYPES_INDISPONIBILITE as readonly string[]).includes(body.type)
    ? body.type
    : null;
  if (!type) return jsonError("Type invalide (PERMISSION, CONGE, MALADIE ou FERIE attendu)", 400);
  const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim().slice(0, 200) : null;

  const employe = await db.employe.findFirst({
    where: { id: body.employeId, organisationId: orgId, active: true },
    include: { user: { select: { name: true } } },
  });
  if (!employe) return jsonError("Employé introuvable ou désactivé", 404);

  const row = await db.indisponibiliteEmploye.upsert({
    where: { employeId_date: { employeId: employe.id, date: body.date } },
    create: {
      employeId: employe.id,
      date: body.date,
      type,
      note,
      createdByUserId: user.id,
    },
    update: { type, note, createdByUserId: user.id },
  });

  const nomPropre = (employe.user.name ?? "").toUpperCase();
  return jsonOk({
    indisponibilite: {
      id: row.id,
      employeId: row.employeId,
      date: row.date,
      type: row.type,
      typeLabel: LABELS_INDISPONIBILITE[row.type] ?? row.type,
      note: row.note,
    },
    message: `${nomPropre} : ${LABELS_INDISPONIBILITE[type] ?? type} déclaré(e) le ${body.date} — aucune alerte et aucune retenue ce jour-là.`,
  });
}

/** DELETE ?orgId&id= — annule une déclaration (jour redevient un jour normal). */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = orgIdFrom(request);
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "conges");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("id requis", 400);

  const row = await db.indisponibiliteEmploye.findFirst({
    where: { id, employe: { organisationId: orgId } },
  });
  if (!row) return jsonError("Déclaration introuvable", 404);

  await db.indisponibiliteEmploye.delete({ where: { id: row.id } });
  return jsonOk({ deleted: true });
}
