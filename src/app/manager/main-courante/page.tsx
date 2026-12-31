import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { MainCouranteClient } from "./main-courante-client";

export const metadata = { title: "Main courante — Syndic SmartOne" };

/** Journal d'audit numérique : chaque scan (heure, visiteur, logement hôte, gardien). */
export default async function ManagerMainCourantePage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/main-courante");
  return <MainCouranteClient />;
}
