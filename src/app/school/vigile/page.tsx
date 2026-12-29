import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import VigileClient from "./vigile-client";

export const metadata = {
  title: "Smart School — Scanner vigile",
};

/** Écran scanneur vigile : session vérifiée côté serveur, rôle GARDIEN/DIRECTEUR côté API. */
export default async function VigilePage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/vigile");
  return <VigileClient />;
}
