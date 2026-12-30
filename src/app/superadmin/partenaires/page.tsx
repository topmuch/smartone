import { getAuthorizedUser } from "@/lib/auth";
import PartenairesClient from "./partenaires-client";

export const metadata = { title: "Partenaires & marketplace — Administration" };

/** Validation des partenaires + commissions marketplace. */
export default async function PartenairesPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <PartenairesClient />;
}
