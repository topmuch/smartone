import { getAuthorizedUser } from "@/lib/auth";
import { getEmailSettings, getSeoSettings, isEmailConfigured } from "@/lib/settings";
import { SettingsClient } from "./settings-client";

export const metadata = { title: "Paramètres — Administration" };

export default async function SuperAdminSettingsPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;

  const [seo, email, emailConfigured] = await Promise.all([
    getSeoSettings(),
    getEmailSettings(),
    isEmailConfigured(),
  ]);

  return (
    <SettingsClient
      seo={seo}
      email={{ ...email, password: emailConfigured ? "********" : "" }}
      emailConfigured={emailConfigured}
    />
  );
}
