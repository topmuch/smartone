import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SecurityClient } from "./security-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Sécurité avancée — SmartOne" };

export default async function SecurityPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/security");
  const moduleBlocked = await guardResidentModulePage(user.id, "securite", "Sécurité avancée");
  if (moduleBlocked) return moduleBlocked;
  return <SecurityClient />;
}
