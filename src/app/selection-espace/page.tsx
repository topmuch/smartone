import type { Metadata } from "next";
import { getSessionUser } from "@/lib/auth";
import { resolveUserContexts } from "@/core/contexts";
import { SelectionEspaceClient, type SpaceCard } from "./selection-espace-client";

export const metadata: Metadata = {
  title: "Choisir votre espace — SmartOne",
};

/**
 * Page intermédiaire entre l'accueil et les espaces authentifiés : on choisit
 * d'abord son portail (Résident, École, Commerce ou Admin), puis la page ouvre
 * l'espace si une session valide existe déjà, sinon le formulaire de
 * connexion dédié. C'est aussi la page sur laquelle on revient après une
 * déconnexion.
 */
export default async function SelectionEspacePage() {
  const user = await getSessionUser();

  let adminHref = "/login/admin";
  let ecoleHref = "/login/ecole";
  let residentHref = "/login/resident";
  let commerceHref = "/login/commerce";
  let adminLabel: string | null = null;
  let ecoleLabel: string | null = null;
  let residentLabel: string | null = null;
  let commerceLabel: string | null = null;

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

    // Espace résident (Smart Cité) : résident, gardien ou syndic.
    const cite = contexts.find((c) => c.type === "CITE");
    if (cite && user.role !== "SUPERADMIN") {
      residentHref = cite.href;
      residentLabel = cite.label.replace("Smart Cité — ", "").replace("Smart Cité", "Ma résidence");
    }

    // Espace commerce (Smart Business).
    const business = contexts.find((c) => c.type === "BUSINESS");
    if (business) {
      commerceHref = business.href;
      commerceLabel = business.label.replace("Smart Business — ", "");
    }
  }

  const cards: SpaceCard[] = [
    {
      key: "resident",
      title: "Résident",
      subtitle: "Smart Cité — résidences sécurisées",
      description:
        "QR d'accès à la résidence, alerte enfant rentré, invités et livreurs, vie de la résidence.",
      cta: residentHref === "/login/resident" ? "Connexion résident" : "Ouvrir mon espace résident",
      href: residentHref,
      badge: residentLabel,
      theme: "green",
    },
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
      key: "commerce",
      title: "Commerce",
      subtitle: "Smart Business — commerces & boutiques",
      description:
        "Ouverture des boutiques en direct, pointage QR avec GPS et selfie, paie du mois automatique.",
      cta: commerceHref === "/login/commerce" ? "Connexion commerce" : "Ouvrir mon espace commerce",
      href: commerceHref,
      badge: commerceLabel,
      theme: "amber",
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
