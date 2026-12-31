import { Suspense } from "react";
import type { Metadata } from "next";
import { TwoPanelLogin } from "../two-panel-login";

export const metadata: Metadata = {
  title: "Connexion administrateur — SmartOne",
};

/** Connexion dédiée aux administrateurs (back-office SmartOne). */
export default function LoginAdminPage() {
  return (
    <Suspense fallback={null}>
      <TwoPanelLogin variant="admin" />
    </Suspense>
  );
}
