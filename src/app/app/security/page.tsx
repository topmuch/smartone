import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SecurityClient } from "./security-client";

export const metadata = { title: "Sécurité avancée — SmartOne" };

export default async function SecurityPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/security");
  return <SecurityClient />;
}
