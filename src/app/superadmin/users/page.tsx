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
        createdAt: true,
        residence: { select: { id: true, name: true, neighborhood: true } },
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
    createdAt: u.createdAt.toISOString(),
    residenceId: u.residence?.id ?? null,
    residenceName: u.residence ? `${u.residence.name} (${u.residence.neighborhood})` : null,
    activeSessions: u._count.sessions,
  }));

  return (
    <UsersClient
      users={rows}
      residences={residences.map((r) => ({ id: r.id, name: `${r.name} (${r.neighborhood})` }))}
    />
  );
}
