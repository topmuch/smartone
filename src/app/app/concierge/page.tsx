import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ConciergeClient } from "./concierge-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Conciergerie — SmartOne" };

export default async function ConciergePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/concierge");
  const moduleBlocked = await guardResidentModulePage(user.id, "conciergerie", "Conciergerie");
  if (moduleBlocked) return moduleBlocked;
  return <ConciergeClient />;
}
