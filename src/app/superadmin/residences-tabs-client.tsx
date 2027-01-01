"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, UserCog } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ResidencesClient, type ResidenceRow } from "./residences-client";
import { ManagersClient, type ManagerRow } from "./managers/managers-client";

export type ResidencesTab = "residences" | "gestionnaires";

/**
 * Onglets de la rubrique « Résidences » : la liste des résidences et la
 * gestion des syndics (ex-onglet « Gestionnaires ») sont regroupées au même
 * endroit — un syndic se nomme toujours pour une résidence donnée.
 */
export function ResidencesTabsClient({
  globalStats,
  residences,
  managers,
  managerResidences,
  initialTab = "residences",
}: {
  globalStats: { residences: number; logements: number; users: number; scansToday: number };
  residences: ResidenceRow[];
  managers: ManagerRow[];
  managerResidences: { id: string; name: string }[];
  initialTab?: ResidencesTab;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ResidencesTab>(initialTab);

  function onTabChange(value: string) {
    const next = value === "gestionnaires" ? "gestionnaires" : "residences";
    setTab(next);
    // URL synchronisée (partage, retour arrière) sans recharger la page.
    router.replace(next === "residences" ? "/superadmin" : `/superadmin?tab=${next}`, { scroll: false });
  }

  return (
    <Tabs value={tab} onValueChange={onTabChange} className="mx-auto max-w-6xl gap-6">
      <TabsList className="h-auto w-full justify-start gap-1 rounded-xl bg-muted/60 p-1 sm:w-auto">
        <TabsTrigger
          value="residences"
          className="gap-2 rounded-lg px-4 py-2 text-sm font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
        >
          <Building2 className="h-4 w-4" aria-hidden="true" />
          Résidences
        </TabsTrigger>
        <TabsTrigger
          value="gestionnaires"
          className="gap-2 rounded-lg px-4 py-2 text-sm font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
        >
          <UserCog className="h-4 w-4" aria-hidden="true" />
          Gestionnaires
        </TabsTrigger>
      </TabsList>

      <TabsContent value="residences" className="mt-0">
        <ResidencesClient globalStats={globalStats} residences={residences} />
      </TabsContent>
      <TabsContent value="gestionnaires" className="mt-0">
        <ManagersClient managers={managers} residences={managerResidences} />
      </TabsContent>
    </Tabs>
  );
}
