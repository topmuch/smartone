import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ResidencesTabsClient, type ResidencesTab } from "./residences-tabs-client";
import type { ManagerRow } from "./managers/managers-client";

export const metadata = { title: "Résidences — Administration" };

export default async function SuperAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const sp = await searchParams;
  const initialTab: ResidencesTab = sp.tab === "gestionnaires" ? "gestionnaires" : "residences";

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

  const [residences, managers, totalLogements, totalUsers, scansToday, logements, memberships, scans7d] =
    await Promise.all([
      db.residence.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          neighborhood: true,
          address: true,
          joinCode: true,
          status: true,
          createdAt: true,
          subscription: { select: { plan: true, status: true, endsAt: true } },
        },
      }),
      db.user.findMany({
        where: { role: "MANAGER" },
        select: { id: true, name: true, residenceId: true },
        orderBy: { name: "asc" },
      }),
      db.logement.count(),
      db.user.count(),
      db.scan.count({ where: { createdAt: { gte: startOfToday } } }),
      db.logement.findMany({ select: { id: true, residenceId: true } }),
      db.logementMember.findMany({
        select: { userId: true, logement: { select: { residenceId: true } } },
      }),
      db.scan.findMany({
        where: { createdAt: { gte: weekStart } },
        select: { logement: { select: { residenceId: true } } },
      }),
    ]);

  const logementsByResidence = new Map<string, number>();
  for (const l of logements) {
    logementsByResidence.set(l.residenceId, (logementsByResidence.get(l.residenceId) ?? 0) + 1);
  }

  const residentsByResidence = new Map<string, Set<string>>();
  for (const m of memberships) {
    const set = residentsByResidence.get(m.logement.residenceId) ?? new Set<string>();
    set.add(m.userId);
    residentsByResidence.set(m.logement.residenceId, set);
  }

  const scansByResidence = new Map<string, number>();
  for (const s of scans7d) {
    const rid = s.logement.residenceId;
    scansByResidence.set(rid, (scansByResidence.get(rid) ?? 0) + 1);
  }

  const rows = residences.map((r) => ({
    id: r.id,
    name: r.name,
    neighborhood: r.neighborhood,
    address: r.address,
    joinCode: r.joinCode,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    subscription: r.subscription
      ? {
          plan: r.subscription.plan,
          status: r.subscription.status,
          endsAt: r.subscription.endsAt ? r.subscription.endsAt.toISOString() : null,
        }
      : null,
    logementsCount: logementsByResidence.get(r.id) ?? 0,
    residentsCount: residentsByResidence.get(r.id)?.size ?? 0,
    scans7d: scansByResidence.get(r.id) ?? 0,
    managers: managers.filter((m) => m.residenceId === r.id).map((m) => m.name),
  }));

  // ── Onglet Gestionnaires (syndics) : mêmes données que l'ancienne page ──
  const [managerRows, managerResidences] = await Promise.all([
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

  const managerList: ManagerRow[] = managerRows.map((m) => ({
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
    <ResidencesTabsClient
      globalStats={{
        residences: residences.length,
        logements: totalLogements,
        users: totalUsers,
        scansToday,
      }}
      residences={rows}
      managers={managerList}
      managerResidences={managerResidences.map((r) => ({ id: r.id, name: `${r.name} (${r.neighborhood})` }))}
      initialTab={initialTab}
    />
  );
}
