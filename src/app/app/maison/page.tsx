import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { MaisonClient } from "./maison-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Maison intelligente — SmartOne" };

export default async function MaisonPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/maison");
  const moduleBlocked = await guardResidentModulePage(user.id, "maison", "Maison intelligente");
  if (moduleBlocked) return moduleBlocked;
  return <MaisonClient />;
}
