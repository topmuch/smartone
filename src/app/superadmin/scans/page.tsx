import { getAuthorizedUser } from "@/lib/auth";
import ScansClient from "./scans-client";

export const metadata = { title: "Journal des scans — Administration" };

/** Supervision sécurité : journal global des 3 produits, fraude, intégrité, export PDF. */
export default async function ScansPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <ScansClient />;
}
