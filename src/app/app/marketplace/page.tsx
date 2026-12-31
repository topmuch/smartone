import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { MarketplaceClient } from "./marketplace-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Marketplace — SmartOne" };

export default async function MarketplacePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/marketplace");
  const moduleBlocked = await guardResidentModulePage(user.id, "marketplace", "Marketplace");
  if (moduleBlocked) return moduleBlocked;
  return <MarketplaceClient />;
}
