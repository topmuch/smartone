import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { CommunityClient } from "./community-client";

export const metadata = { title: "Communauté — SmartOne" };

export default async function CommunityPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/community");
  return <CommunityClient />;
}
