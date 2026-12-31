import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { StaffClient } from "./staff-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Mon personnel — SmartOne" };

export default async function StaffPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/staff");
  const moduleBlocked = await guardResidentModulePage(user.id, "personnel", "Personnel de maison");
  if (moduleBlocked) return moduleBlocked;
  return <StaffClient />;
}
