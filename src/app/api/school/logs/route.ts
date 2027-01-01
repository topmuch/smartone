// ─────────────────────────────────────────────────────────────
// SCHOOL — Logs de l'école (connexions + actions sensibles). DIRECTEUR.
// GET ?orgId&from?&to?&person?&result? (result = ok|echec)
// Le directeur ne voit QUE les journaux de son école.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";

const LIMIT = 500;

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const orgId = params.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const from = params.get("from");
  const to = params.get("to");
  const person = params.get("person")?.trim().toLowerCase() ?? "";
  const result = params.get("result"); // ok | echec

  const createdAt: Record<string, Date> = {};
  if (from) createdAt.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) createdAt.lte = new Date(`${to}T23:59:59.999Z`);
  const hasDate = Object.keys(createdAt).length > 0;

  const [connexions, actions] = await Promise.all([
    db.loginLog.findMany({
      where: {
        orgId,
        ...(hasDate ? { createdAt } : {}),
        ...(result === "ok" ? { success: true } : result === "echec" ? { success: false } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
    }),
    db.actionLog.findMany({
      where: { orgId, ...(hasDate ? { createdAt } : {}) },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
    }),
  ]);

  const filtreConnexions = <T extends { userName: string }>(rows: T[]) =>
    person ? rows.filter((r) => r.userName.toLowerCase().includes(person)) : rows;
  const filtreActions = <T extends { actorName: string }>(rows: T[]) =>
    person ? rows.filter((r) => r.actorName.toLowerCase().includes(person)) : rows;

  return jsonOk({
    connexions: filtreConnexions(connexions).map((l) => ({
      id: l.id,
      at: l.createdAt.toISOString(),
      userName: l.userName,
      role: l.role,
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
      detail: a.detail,
    })),
  });
}
