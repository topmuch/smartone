import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { CommunityManagerClient } from "./community-manager-client";

export const metadata = { title: "Communauté — Syndic SmartOne" };

export default async function ManagerCommunityPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/community");
  return <CommunityManagerClient />;
}
