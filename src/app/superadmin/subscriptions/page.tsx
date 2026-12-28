import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { SubscriptionsClient, type SubscriptionRow } from "./subscriptions-client";

export const metadata = { title: "Abonnements — Administration" };

export default async function SuperAdminSubscriptionsPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const residences = await db.residence.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      neighborhood: true,
      status: true,
      subscription: {
        select: { id: true, plan: true, status: true, startsAt: true, endsAt: true, residenceId: true },
      },
    },
  });

  const rows: SubscriptionRow[] = residences.map((r) => ({
    id: r.id,
    name: r.name,
    neighborhood: r.neighborhood,
    residenceStatus: r.status,
    subscription: r.subscription
      ? {
          id: r.subscription.id,
          plan: r.subscription.plan,
          status: r.subscription.status,
          startsAt: r.subscription.startsAt.toISOString(),
          endsAt: r.subscription.endsAt ? r.subscription.endsAt.toISOString() : null,
        }
      : null,
  }));

  return <SubscriptionsClient residences={rows} />;
}
