import { getAuthorizedUser } from "@/lib/auth";
import CommunicationClient from "./communication-client";

export const metadata = { title: "Communication globale — Administration" };

/** Communication plateforme : notifications ciblées, bannière app, WhatsApp en masse. */
export default async function CommunicationPage() {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) return null;
  return <CommunicationClient />;
}
