import type { Metadata } from "next";
import { getSessionUser } from "@/lib/auth";
import { resolveUserContexts } from "@/core/contexts";
import { SelectionEspaceClient, type SpaceCard } from "./selection-espace-client";

export const metadata: Metadata = {
  title: "Choisir votre espace — SmartOne",
};

/**
 * Page intermédiaire entre l'accueil et les espaces authentifiés : on choisit
 * d'abord son portail (École ou Admin), puis la page ouvre l'espace si une
 * session valide existe déjà, sinon le formulaire de connexion dédié.
 * C'est aussi la page sur laquelle on revient après une déconnexion.
 */
export default async function SelectionEspacePage() {
  const user = await getSessionUser();

  let adminHref = "/login/admin";
  let ecoleHref = "/login/ecole";
  let adminLabel: string | null = null;
  let ecoleLabel: string | null = null;

  if (user) {
    const contexts = await resolveUserContexts({ id: user.id, role: user.role, residenceId: user.residenceId });

    // Console d'administration : accessible aux super-administrateurs.
    if (user.role === "SUPERADMIN") {
      adminHref = "/superadmin";
      adminLabel = `Connecté : ${user.name}`;
    }

    // Espace école : première appartenance Smart School active de l'utilisateur.
    const school = contexts.find((c) => c.type === "SCHOOL");
    if (school) {
      ecoleHref = school.href;
      ecoleLabel = school.label.replace("Smart School — ", "");
    }
  }

  const cards: SpaceCard[] = [
    {
      key: "ecole",
      title: "École",
      subtitle: "Smart School — direction, enseignants, vigiles et parents",
      description:
        "Présences par scan QR, journal horodaté serveur, messagerie vocale avec les parents.",
      cta: ecoleHref === "/login/ecole" ? "Connexion école" : "Ouvrir mon espace école",
      href: ecoleHref,
      badge: ecoleLabel,
      theme: "blue",
    },
    {
      key: "admin",
      title: "Admin",
      subtitle: "Back-office SmartOne — console d'administration",
      description:
        "Supervisez les organisations, les abonnements, les utilisateurs et tous les scans.",
      cta: adminHref === "/login/admin" ? "Connexion administrateur" : "Ouvrir la console admin",
      href: adminHref,
      badge: adminLabel,
      theme: "purple",
    },
  ];

  return <SelectionEspaceClient cards={cards} />;
}
