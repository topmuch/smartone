import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LessonsClient } from "./lessons-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Cours à domicile — SmartOne" };

export default async function LessonsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/lessons");
  const moduleBlocked = await guardResidentModulePage(user.id, "cours", "Cours à domicile");
  if (moduleBlocked) return moduleBlocked;
  return <LessonsClient />;
}
