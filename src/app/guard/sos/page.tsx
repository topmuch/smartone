import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { GuardSosClient } from "./sos-client";

export const metadata = { title: "Alertes SOS — Guérite" };

export default async function GuardSosPage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard/sos");
  return <GuardSosClient />;
}
