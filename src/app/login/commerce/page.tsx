import { Suspense } from "react";
import type { Metadata } from "next";
import { TwoPanelLogin } from "../two-panel-login";

export const metadata: Metadata = {
  title: "Connexion commerce — Smart Business",
};

/** Connexion dédiée commerces (Smart Business) : double volet infos + formulaire. */
export default function LoginCommercePage() {
  return (
    <Suspense fallback={null}>
      <TwoPanelLogin variant="commerce" />
    </Suspense>
  );
}
