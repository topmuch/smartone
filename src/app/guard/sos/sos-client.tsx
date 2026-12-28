"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, Phone, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn, formatDateTime, formatPhone } from "@/lib/utils";

type SosDto = {
  id: string;
  logementName: string;
  authorName: string;
  authorPhone: string;
  message: string | null;
  statut: string;
  prisEnChargePar: string | null;
  prisEnChargeAt: string | null;
  closedAt: string | null;
  createdAt: string;
};

const STATUT_CLASSES: Record<string, string> = {
  ACTIVE: "bg-red-600 text-white animate-pulse",
  TAKEN: "bg-amber-500 text-white",
  CLOSED: "bg-stone-200 text-stone-700",
};

const STATUT_LABELS: Record<string, string> = {
  ACTIVE: "ALERTE ACTIVE",
  TAKEN: "Prise en charge",
  CLOSED: "Clôturée",
};

export function GuardSosClient() {
  const [alerts, setAlerts] = useState<SosDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/guard/sos");
    const data = await res.json();
    setLoading(false);
    if (res.ok) setAlerts(data.alerts);
  }, []);

  useEffect(() => {
    void load();
    // Polling temps réel toutes les 5s (alertes actives)
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, [load]);

  async function act(id: string, action: "take" | "close") {
    setBusyId(id);
    const res = await fetch("/api/guard/sos", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    const data = await res.json();
    setBusyId(null);
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    toast.success(action === "take" ? "Prise en charge confirmée — le résident la voit en direct." : "Alerte clôturée.");
    await load();
  }

  const active = alerts.filter((a) => a.statut === "ACTIVE");
  const others = alerts.filter((a) => a.statut !== "ACTIVE");

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <AlertTriangle className="h-6 w-6 text-red-600" /> Alertes SOS
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">Actualisation automatique toutes les 5 secondes.</p>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && active.length > 0 && (
        <section className="space-y-3">
          {active.map((a) => (
            <Card key={a.id} className="border-red-600 bg-red-50 shadow-lg">
              <CardContent className="p-5">
                <p className="flex items-center gap-2 text-lg font-black text-red-700">
                  <span className={cn("rounded-full px-3 py-1 text-xs", STATUT_CLASSES[a.statut])}>{STATUT_LABELS[a.statut]}</span>
                  SOS — {a.logementName}
                </p>
                <p className="mt-2 text-sm">
                  Déclenchée par <b>{a.authorName}</b> à {formatDateTime(a.createdAt)}
                  {a.authorPhone && (
                    <a href={`tel:${a.authorPhone}`} className="ml-2 inline-flex items-center gap-1 font-semibold text-emerald-700 underline">
                      <Phone className="h-3.5 w-3.5" /> {formatPhone(a.authorPhone)}
                    </a>
                  )}
                </p>
                {a.message && <p className="mt-1.5 rounded-lg bg-white p-2.5 text-sm">Contexte : {a.message}</p>}
                <Button className="mt-3 w-full bg-red-600 text-white hover:bg-red-700" disabled={busyId === a.id} onClick={() => act(a.id, "take")}>
                  {busyId === a.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                  Confirmer la prise en charge
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {!loading && active.length === 0 && (
        <Card className="p-8 text-center text-sm text-muted-foreground">Aucune alerte SOS active. Tout est calme.</Card>
      )}

      {others.length > 0 && (
        <>
          <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">Prises en charge récentes</h2>
          <div className="space-y-2">
            {others.slice(0, 15).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-sm">
                <div>
                  <p className="font-medium">
                    SOS {a.logementName} · {a.authorName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(a.createdAt)}
                    {a.prisEnChargePar ? ` · pris en charge par ${a.prisEnChargePar}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", STATUT_CLASSES[a.statut])}>
                    {STATUT_LABELS[a.statut]}
                  </span>
                  {a.statut === "TAKEN" && (
                    <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50" disabled={busyId === a.id} onClick={() => act(a.id, "close")}>
                      <ShieldOff className="mr-1 h-3.5 w-3.5" /> Clôturer
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
