import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { UsersClient, type UserRow } from "./users-client";

export const metadata = { title: "Utilisateurs — Administration" };

export default async function SuperAdminUsersPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const [users, residences] = await Promise.all([
    db.user.findMany({
      orderBy: [{ role: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        isVerified: true,
        blocked: true,
        createdAt: true,
        residence: { select: { id: true, name: true, neighborhood: true } },
        membresOrganisations: {
          where: { status: "ACTIVE" },
          select: { role: true, organisation: { select: { name: true, type: true } } },
        },
        _count: { select: { sessions: true } },
      },
    }),
    db.residence.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, neighborhood: true },
    }),
  ]);

  const rows: UserRow[] = users.map((u) => ({
    id: u.id,
    name: u.name,
    phone: u.phone,
    email: u.email,
    role: u.role,
    isVerified: u.isVerified,
    blocked: u.blocked,
    createdAt: u.createdAt.toISOString(),
    residenceId: u.residence?.id ?? null,
    residenceName: u.residence ? `${u.residence.name} (${u.residence.neighborhood})` : null,
    organisations: u.membresOrganisations.map((m) => ({
      role: m.role,
      nom: m.organisation.name,
      type: m.organisation.type,
    })),
    activeSessions: u._count.sessions,
  }));

  return (
    <UsersClient
      users={rows}
      residences={residences.map((r) => ({ id: r.id, name: `${r.name} (${r.neighborhood})` }))}
    />
  );
}
