"use client";

import { AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";

type SosRow = {
  id: string;
  logementName: string;
  authorName: string;
  message: string | null;
  statut: string;
  prisEnChargePar: string | null;
  createdAt: string;
  closedAt: string | null;
};

const STATUT_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  TAKEN: "Prise en charge",
  CLOSED: "Clôturée",
};

const STATUT_CLASSES: Record<string, string> = {
  ACTIVE: "bg-red-100 text-red-800",
  TAKEN: "bg-amber-100 text-amber-800",
  CLOSED: "bg-stone-100 text-stone-700",
};

export function ManagerSosClient({ alerts }: { alerts: SosRow[] }) {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <AlertTriangle className="h-6 w-6 text-red-600" /> Historique SOS
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Confidentiel : visible uniquement par le syndic et la sécurité de la résidence.
        </p>
      </div>

      {alerts.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">Aucune alerte SOS enregistrée.</Card>
      )}

      <div className="space-y-2">
        {alerts.map((a) => (
          <Card key={a.id}>
            <CardContent className="p-4">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                SOS — {a.logementName}
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUT_CLASSES[a.statut]}`}>
                  {STATUT_LABELS[a.statut]}
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Déclenchée par {a.authorName} le {formatDateTime(a.createdAt)}
                {a.prisEnChargePar ? ` · prise en charge par ${a.prisEnChargePar}` : ""}
                {a.closedAt ? ` · clôturée le ${formatDateTime(a.closedAt)}` : ""}
              </p>
              {a.message && <p className="mt-1.5 rounded-lg bg-muted p-2.5 text-sm">Contexte : {a.message}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
