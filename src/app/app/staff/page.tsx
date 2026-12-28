import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { StaffClient } from "./staff-client";

export const metadata = { title: "Mon personnel — SmartOne" };

export default async function StaffPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/staff");
  return <StaffClient />;
}
