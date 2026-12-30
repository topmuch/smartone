import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import InscriptionClient from "./inscription-client";

export const metadata = { title: "Créer votre boutique — Smart Business" };

/**
 * Inscription publique du patron : il crée lui-même sa boutique sur la
 * plateforme (compte + organisation + première boutique + QR mural).
 * Si une session existe déjà, on le renvoie à son espace.
 */
export default async function BusinessInscriptionPage() {
  const user = await getAuthorizedUser([]);
  if (user) redirect("/business");
  return <InscriptionClient />;
}
