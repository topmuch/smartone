import { getAuthorizedUser } from "@/lib/auth";
import FacturationClient from "./facturation-client";

export const metadata = { title: "Facturation des organisations — Administration" };

/** Abonnements et facturation des clients Smart School / Smart Business. */
export default async function FacturationPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <FacturationClient />;
}
