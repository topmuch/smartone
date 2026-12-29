import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { MarketplaceManagerClient } from "./marketplace-manager-client";

export const metadata = { title: "Marketplace — Syndic SmartOne" };

export default async function ManagerMarketplacePage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/marketplace");
  return <MarketplaceManagerClient />;
}
