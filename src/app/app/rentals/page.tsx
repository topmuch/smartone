import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { RentalsClient } from "./rentals-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Locations — SmartOne" };

export default async function RentalsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/rentals");
  const moduleBlocked = await guardResidentModulePage(user.id, "locations", "Locations");
  if (moduleBlocked) return moduleBlocked;
  return <RentalsClient />;
}
