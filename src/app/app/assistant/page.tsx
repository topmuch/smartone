import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AssistantClient } from "./assistant-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Assistant IA — SmartOne" };

export default async function AssistantPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/assistant");
  const moduleBlocked = await guardResidentModulePage(user.id, "assistant", "Assistant IA");
  if (moduleBlocked) return moduleBlocked;
  return <AssistantClient />;
}
