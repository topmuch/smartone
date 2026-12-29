import { Suspense } from "react";
import type { Metadata } from "next";
import { TwoPanelLogin } from "./two-panel-login";

export const metadata: Metadata = {
  title: "Connexion",
};

/** Page de connexion universelle : le serveur route ensuite vers le bon espace. */
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <TwoPanelLogin variant="general" />
    </Suspense>
  );
}
