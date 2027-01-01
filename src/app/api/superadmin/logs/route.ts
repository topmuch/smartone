// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Logs de toutes les écoles (avec filtre par école).
// GET ?orgId?&from?&to?&person?&result?
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

const LIMIT = 500;

export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId") || null;
  const from = params.get("from");
  const to = params.get("to");
  const person = params.get("person")?.trim().toLowerCase() ?? "";
  const result = params.get("result");

  const createdAt: Record<string, Date> = {};
  if (from) createdAt.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) createdAt.lte = new Date(`${to}T23:59:59.999Z`);
  const hasDate = Object.keys(createdAt).length > 0;

  const [connexions, actions, ecoles] = await Promise.all([
    db.loginLog.findMany({
      where: {
        ...(orgId ? { orgId } : {}),
        ...(hasDate ? { createdAt } : {}),
        ...(result === "ok" ? { success: true } : result === "echec" ? { success: false } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
    }),
    db.actionLog.findMany({
      where: { ...(orgId ? { orgId } : {}), ...(hasDate ? { createdAt } : {}) },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
    }),
    db.organisation.findMany({ where: { type: "SCHOOL" }, select: { id: true, name: true, deletedAt: true }, orderBy: { name: "asc" } }),
  ]);

  const filtreConnexions = <T extends { userName: string }>(rows: T[]) =>
    person ? rows.filter((r) => r.userName.toLowerCase().includes(person)) : rows;
  const filtreActions = <T extends { actorName: string }>(rows: T[]) =>
    person ? rows.filter((r) => r.actorName.toLowerCase().includes(person)) : rows;

  return jsonOk({
    ecoles: ecoles.map((o) => ({ id: o.id, name: o.name, deleted: Boolean(o.deletedAt) })),
    connexions: filtreConnexions(connexions).map((l) => ({
      id: l.id,
      at: l.createdAt.toISOString(),
      userName: l.userName,
      role: l.role,
      orgName: l.orgName,
      email: l.email,
      success: l.success,
      reason: l.reason,
      userAgent: l.userAgent,
    })),
    actions: filtreActions(actions).map((a) => ({
      id: a.id,
      at: a.createdAt.toISOString(),
      actorName: a.actorName,
      action: a.action,
      targetUser: a.targetUser,
      orgName: a.orgName,
      detail: a.detail,
    })),
  });
}
