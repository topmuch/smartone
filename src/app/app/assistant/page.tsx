import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AssistantClient } from "./assistant-client";

export const metadata = { title: "Assistant IA — SmartOne" };

export default async function AssistantPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/assistant");
  return <AssistantClient />;
}
