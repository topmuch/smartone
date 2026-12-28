import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ConciergeBackofficeClient } from "./concierge-backoffice-client";

export const metadata = { title: "Conciergerie — Administration" };

export default async function SuperadminConciergePage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) redirect("/login?next=/superadmin/concierge");
  return <ConciergeBackofficeClient />;
}
