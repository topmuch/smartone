import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ConciergeClient } from "./concierge-client";

export const metadata = { title: "Conciergerie — SmartOne" };

export default async function ConciergePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/concierge");
  return <ConciergeClient />;
}
