import { Suspense } from "react";
import type { Metadata } from "next";
import { TwoPanelLogin } from "../two-panel-login";

export const metadata: Metadata = {
  title: "Connexion résident — Smart Cité",
};

/** Connexion dédiée résidents (Smart Cité) : double volet infos + formulaire. */
export default function LoginResidentPage() {
  return (
    <Suspense fallback={null}>
      <TwoPanelLogin variant="resident" />
    </Suspense>
  );
}
