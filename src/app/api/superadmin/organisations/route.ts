// ─────────────────────────────────────────────────────────────
// SUPERADMIN — Organisations multi-produits (Smart School / Smart Business).
// GET ?type=SCHOOL|BUSINESS → organisations + responsables (nom, tél, rôle)
//                             + compteurs (classes, élèves, boutiques, employés).
// La création passe par POST /api/core/organisations (superadmin uniquement).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { ROLE_LABELS, parseOrgConfig } from "@/core/org";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const type = new URL(request.url).searchParams.get("type");
  const where =
    type === "SCHOOL" || type === "BUSINESS"
      ? { type }
      : { type: { in: ["SCHOOL", "BUSINESS"] } };

  const orgs = await db.organisation.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      membres: {
        where: { status: "ACTIVE" },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              phone: true,
              email: true,
              role: true,
              residenceId: true,
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { eleves: true, unites: true, employes: true } },
    },
  });

  const organisations = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    type: o.type,
    neighborhood: o.neighborhood,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
    config: parseOrgConfig(o.config),
    responsables: o.membres.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      phone: m.user.phone,
      email: m.user.email,
      isGeneratedEmail: Boolean(m.user.email?.endsWith("@smartone.pro")),
      role: m.role,
      roleLabel: ROLE_LABELS[m.role] ?? m.role,
    })),
    nbEleves: o._count.eleves,
    nbUnites: o._count.unites,
    nbEmployes: o._count.employes,
  }));

  return jsonOk({ organisations });
}
