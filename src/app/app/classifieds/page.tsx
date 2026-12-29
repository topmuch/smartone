import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ClassifiedsClient } from "./classifieds-client";

export const metadata = { title: "Petites annonces — SmartOne" };

export default async function ClassifiedsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/classifieds");
  return <ClassifiedsClient />;
}
