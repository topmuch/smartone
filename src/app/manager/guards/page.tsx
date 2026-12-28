import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { GuardsClient, type GuardRow } from "./guards-client";

export const metadata = { title: "Gardiens — Espace syndic" };

export default async function ManagerGuardsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const guards = await db.user.findMany({
    where: { role: "GUARD", residenceId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, phone: true, isVerified: true, createdAt: true },
  });

  const rows: GuardRow[] = guards.map((g) => ({
    id: g.id,
    name: g.name,
    phone: g.phone,
    isVerified: g.isVerified,
    createdAt: g.createdAt.toISOString(),
  }));

  return <GuardsClient guards={rows} />;
}
