import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AmenitiesClient } from "./amenities-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Espaces communs — SmartOne" };

export default async function AmenitiesPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/amenities");
  const moduleBlocked = await guardResidentModulePage(user.id, "espaces", "Espaces communs");
  if (moduleBlocked) return moduleBlocked;
  return <AmenitiesClient />;
}
