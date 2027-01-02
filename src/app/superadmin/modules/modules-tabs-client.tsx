"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Blocks, ConciergeBell, Handshake } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ModulesClient from "./modules-client";
import { ConciergeBackofficeClient } from "../concierge/concierge-backoffice-client";
import PartenairesClient from "../partenaires/partenaires-client";

export type ModulesTab = "modules" | "conciergerie" | "partenaires";

/**
 * Onglets de la rubrique « Modules » : la configuration des modules par
 * organisation, le back-office conciergerie (ex-onglet « Conciergerie »)
 * et les partenaires & commissions (ex-onglet « Partenaires ») sont
 * regroupés au même endroit.
 */
export function ModulesTabsClient({
  adminName,
  initialTab = "modules",
}: {
  adminName: string;
  initialTab?: ModulesTab;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ModulesTab>(initialTab);

  function onTabChange(value: string) {
    const next = value === "conciergerie" ? "conciergerie" : value === "partenaires" ? "partenaires" : "modules";
    setTab(next);
    // URL synchronisée (partage, retour arrière) sans recharger la page.
    router.replace(
      next === "modules" ? "/superadmin/modules" : `/superadmin/modules?tab=${next}`,
      { scroll: false }
    );
  }

  return (
    <Tabs value={tab} onValueChange={onTabChange} className="gap-5">
      <TabsList className="h-auto w-full justify-start gap-1 rounded-xl bg-muted/60 p-1 sm:w-auto">
        <TabsTrigger
          value="modules"
          className="gap-2 rounded-lg px-4 py-2 text-sm font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
        >
          <Blocks className="h-4 w-4" aria-hidden="true" />
          Modules
        </TabsTrigger>
        <TabsTrigger
          value="conciergerie"
          className="gap-2 rounded-lg px-4 py-2 text-sm font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
        >
          <ConciergeBell className="h-4 w-4" aria-hidden="true" />
          Conciergerie
        </TabsTrigger>
        <TabsTrigger
          value="partenaires"
          className="gap-2 rounded-lg px-4 py-2 text-sm font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
        >
          <Handshake className="h-4 w-4" aria-hidden="true" />
          Partenaires
        </TabsTrigger>
      </TabsList>

      <TabsContent value="modules" className="mt-0">
        <div className="flex flex-col gap-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Blocks className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Modules</h1>
              <p className="text-sm text-muted-foreground">
                Activez ou désactivez chaque fonctionnalité, organisation par organisation. Désactiver un module cache ses
                écrans et bloque ses API — les données sont conservées intactes et réapparaissent à la réactivation.
              </p>
            </div>
          </div>
          <ModulesClient adminName={adminName} />
        </div>
      </TabsContent>

      <TabsContent value="conciergerie" className="mt-0">
        <ConciergeBackofficeClient />
      </TabsContent>

      <TabsContent value="partenaires" className="mt-0">
        <PartenairesClient />
      </TabsContent>
    </Tabs>
  );
}
