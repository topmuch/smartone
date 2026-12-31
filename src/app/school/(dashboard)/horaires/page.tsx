import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import HorairesClient from "./horaires-client";

export const metadata = {
  title: "Smart School — Horaires & alertes",
};

/** Réglages horaires de l'école (règle 14) : session vérifiée côté serveur. */
export default async function SchoolHorairesPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/horaires");
  return <HorairesClient />;
}
