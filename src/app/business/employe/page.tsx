import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import EmployeClient from "./employe-client";

export const metadata = { title: "Mon pointage — Smart Business" };

/** PWA employé : QR rotatif + pointage BYOD — session vérifiée serveur, rôle via /api/core/organisations. */
export default async function BusinessEmployePage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business/employe");
  return <EmployeClient />;
}
