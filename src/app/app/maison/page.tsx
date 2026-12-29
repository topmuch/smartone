import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { MaisonClient } from "./maison-client";

export const metadata = { title: "Maison intelligente — SmartOne" };

export default async function MaisonPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/maison");
  return <MaisonClient />;
}
