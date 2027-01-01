import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { Suspense } from "react";
import { ChangePasswordClient } from "./change-password-client";
import { homeFromContexts, resolveUserContexts } from "@/core/contexts";

export const metadata = { title: "Nouveau mot de passe — SmartOne" };

/** Première connexion (identifiants générés) : page simple et claire —
 *  modifier le mot de passe provisoire, le confirmer, puis arrivée DIRECTE
 *  dans l'espace de la personne (jamais « Mes organisations »). */
export default async function ChangePasswordPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/changer-mot-de-passe");

  // Mot de passe déjà changé : pas de formulaire — arrivée directe dans
  // l'espace du compte (école / commerce / cité).
  if (!user.mustChangePassword) {
    const contexts = await resolveUserContexts({
      id: user.id,
      role: user.role,
      residenceId: user.residenceId,
    });
    redirect(homeFromContexts(contexts, user.role));
  }

  return (
    <Suspense fallback={null}>
      <ChangePasswordClient userName={user.name} />
    </Suspense>
  );
}
