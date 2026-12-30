import { getAuthorizedUser } from "@/lib/auth";
import {
  getBanniereSysteme,
  getCategoriesPartenaires,
  getClesPaiement,
  getEmailSettings,
  getFormulesPrix,
  getSeoSettings,
  getVilles,
  isEmailConfigured,
} from "@/lib/settings";
import { SettingsClient } from "./settings-client";
import { SystemeCard } from "./systeme-card";

export const metadata = { title: "Paramètres — Administration" };

export default async function SuperAdminSettingsPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const [seo, email, villes, categories, cles, formules, banniere] = await Promise.all([
    getSeoSettings(),
    getEmailSettings(),
    getVilles(),
    getCategoriesPartenaires(),
    getClesPaiement(),
    getFormulesPrix(),
    getBanniereSysteme(),
  ]);
  const emailConfigured = await isEmailConfigured();

  return (
    <div className="space-y-5">
      <SettingsClient
        seo={seo}
        email={{ ...email, password: emailConfigured ? "********" : "" }}
        emailConfigured={emailConfigured}
      />
      <SystemeCard villes={villes} categories={categories} cles={cles} formules={formules} />
      {banniere.actif ? (
        <p className="text-xs text-muted-foreground">
          Bannière active : « {banniere.message} » — modifiable dans Communication.
        </p>
      ) : null}
    </div>
  );
}
