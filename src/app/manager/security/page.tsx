import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SecurityManagerClient } from "./security-manager-client";

export const metadata = { title: "Sécurité — Syndic SmartOne" };

export default async function ManagerSecurityPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/security");
  return <SecurityManagerClient />;
}
