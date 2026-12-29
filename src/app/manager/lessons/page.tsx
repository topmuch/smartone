import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LessonsManagerClient } from "./lessons-manager-client";

export const metadata = { title: "Cours à domicile — Syndic" };

export default async function ManagerLessonsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/lessons");
  if (!user.residenceId) redirect("/manager");
  return <LessonsManagerClient />;
}
