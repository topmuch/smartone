import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { MarketplaceClient } from "./marketplace-client";

export const metadata = { title: "Marketplace — SmartOne" };

export default async function MarketplacePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/marketplace");
  return <MarketplaceClient />;
}
