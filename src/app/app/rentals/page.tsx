import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { RentalsClient } from "./rentals-client";

export const metadata = { title: "Locations — SmartOne" };

export default async function RentalsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/rentals");
  return <RentalsClient />;
}
