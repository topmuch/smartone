import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LessonsClient } from "./lessons-client";

export const metadata = { title: "Cours à domicile — SmartOne" };

export default async function LessonsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/lessons");
  return <LessonsClient />;
}
