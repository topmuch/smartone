import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AmenitiesClient } from "./amenities-client";

export const metadata = { title: "Espaces communs — SmartOne" };

export default async function AmenitiesPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/amenities");
  return <AmenitiesClient />;
}
