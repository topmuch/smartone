import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import CantineBusClient from "./cantine-bus-client";

export const metadata = {
  title: "Smart School — Cantine & Bus",
};

/** Gestion cantine + bus scolaire : session vérifiée côté serveur, rôle côté client. */
export default async function CantineBusPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/cantine-bus");
  return <CantineBusClient />;
}
