import { Suspense } from "react";
import type { Metadata } from "next";
import { TwoPanelLogin } from "../two-panel-login";

export const metadata: Metadata = {
  title: "Connexion école — Smart School",
};

/** Connexion dédiée écoles (Smart School) : double volet infos + formulaire. */
export default function LoginEcolePage() {
  return (
    <Suspense fallback={null}>
      <TwoPanelLogin variant="ecole" />
    </Suspense>
  );
}
