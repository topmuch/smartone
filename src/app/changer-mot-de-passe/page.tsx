import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { Suspense } from "react";
import { ChangePasswordClient } from "./change-password-client";

export const metadata = { title: "Nouveau mot de passe — SmartOne" };

/** Changement OBLIGATOIRE du mot de passe temporaire à la première connexion :
 *  aucun autre écran n'est accessible tant que le mot de passe n'est pas défini. */
export default async function ChangePasswordPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/changer-mot-de-passe");
  return (
    <Suspense fallback={null}>
      <ChangePasswordClient userName={user.name} />
    </Suspense>
  );
}
