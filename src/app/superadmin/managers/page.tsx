import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ManagersClient, type ManagerRow } from "./managers-client";

export const metadata = { title: "Gestionnaires — Administration" };

export default async function SuperAdminManagersPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const [managers, residences] = await Promise.all([
    db.user.findMany({
      where: { role: "MANAGER" },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        isVerified: true,
        createdAt: true,
        residence: { select: { id: true, name: true, neighborhood: true } },
      },
    }),
    db.residence.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, neighborhood: true },
    }),
  ]);

  const rows: ManagerRow[] = managers.map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    email: m.email,
    isVerified: m.isVerified,
    createdAt: m.createdAt.toISOString(),
    residenceId: m.residence?.id ?? null,
    residenceName: m.residence ? `${m.residence.name} (${m.residence.neighborhood})` : null,
  }));

  return (
    <ManagersClient
      managers={rows}
      residences={residences.map((r) => ({ id: r.id, name: `${r.name} (${r.neighborhood})` }))}
    />
  );
}
