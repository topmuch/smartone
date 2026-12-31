import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ClassifiedsClient } from "./classifieds-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Petites annonces — SmartOne" };

export default async function ClassifiedsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/classifieds");
  const moduleBlocked = await guardResidentModulePage(user.id, "classifieds", "Petites annonces");
  if (moduleBlocked) return moduleBlocked;
  return <ClassifiedsClient />;
}
