"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SosStatut = "ACTIVE" | "TAKEN" | "CLOSED";

/**
 * Bouton SOS Santé : appui long de 3 secondes (anti faux clic), puis écran
 * d'alerte en direct avec statut de prise en charge par la sécurité.
 */
export function SosButton() {
  const [holdProgress, setHoldProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [alertId, setAlertId] = useState<string | null>(null);
  const [statut, setStatut] = useState<SosStatut>("ACTIVE");
  const [prisEnChargePar, setPrisEnChargePar] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  // Polling du statut pendant qu'une alerte est ouverte
  useEffect(() => {
    if (!alertId) return;
    const interval = setInterval(async () => {
      const res = await fetch(`/api/app/sos/${alertId}`);
      if (!res.ok) return;
      const data = await res.json();
      setStatut(data.alerte.statut);
      setPrisEnChargePar(data.alerte.prisEnChargePar);
    }, 4000);
    return () => clearInterval(interval);
  }, [alertId]);

  function startHold() {
    if (triggering || alertId) return;
    setHolding(true);
    setHoldProgress(0);
    const start = Date.now();
    timerRef.current = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / 3000) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        stopHold();
        void trigger();
      }
    }, 60);
  }

  function stopHold() {
    setHolding(false);
    setHoldProgress(0);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function trigger() {
    setTriggering(true);
    const res = await fetch("/api/app/sos", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const data = await res.json();
    setTriggering(false);
    if (!res.ok) {
      toast.error(data.error ?? "Impossible d'envoyer l'alerte SOS");
      return;
    }
    setAlertId(data.id);
    setStatut("ACTIVE");
    setPrisEnChargePar(null);
    navigator.vibrate?.([200, 100, 200, 100, 200]);
  }

  async function cancelAlert() {
    if (!alertId) return;
    const res = await fetch(`/api/app/sos/${alertId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Impossible d'annuler");
      return;
    }
    toast.success("Alerte SOS annulée.");
    setAlertId(null);
  }

  return (
    <>
      <button
        type="button"
        aria-label="Bouton SOS santé — maintenir 3 secondes"
        onPointerDown={startHold}
        onPointerUp={stopHold}
        onPointerLeave={stopHold}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          "relative flex min-h-[92px] w-full select-none flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-red-700 bg-red-600 text-white shadow-lg transition-transform active:scale-[0.98]",
          holding && "scale-[0.98] shadow-inner"
        )}
      >
        {holding && (
          <span
            className="absolute inset-y-0 left-0 bg-red-800 transition-none"
            style={{ width: `${holdProgress}%` }}
            aria-hidden="true"
          />
        )}
        <span className="relative z-10 flex items-center gap-2 text-xl font-black tracking-widest">
          <AlertTriangle className="h-6 w-6" /> SOS SANTÉ
        </span>
        <span className="relative z-10 mt-0.5 text-[11px] font-medium opacity-90">
          {holding ? "Continuez de maintenir…" : "Maintenir 3 secondes"}
        </span>
      </button>

      {/* Écran d'alerte en cours */}
      {(triggering || alertId) && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-6 bg-red-950/97 p-6 text-center text-white">
          <AlertTriangle className="h-16 w-16 animate-pulse text-red-400" />
          {triggering ? (
            <p className="text-lg font-semibold">Envoi de l&apos;alerte…</p>
          ) : (
            <>
              <h2 className="text-2xl font-black tracking-wide">ALERTE SOS ENVOYÉE</h2>
              <p className="max-w-sm text-sm text-red-100">
                La sécurité de la résidence, le médecin de garde et les membres principaux de votre maison
                ont été notifiés avec votre position.
              </p>
              {statut === "ACTIVE" && (
                <p className="flex items-center gap-2 rounded-xl bg-red-900 px-4 py-3 text-sm font-semibold">
                  <Loader2 className="h-5 w-5 animate-spin" /> En attente de prise en charge par la guérite…
                </p>
              )}
              {statut === "TAKEN" && (
                <p className="flex flex-col items-center gap-1.5 rounded-xl bg-emerald-800 px-5 py-4">
                  <span className="flex items-center gap-2 text-base font-bold">
                    <ShieldCheck className="h-5 w-5" /> Prise en charge confirmée
                  </span>
                  <span className="text-sm text-emerald-100">
                    {prisEnChargePar ? `${prisEnChargePar} (guérite) est en route / s'occupe de vous.` : "La sécurité s'occupe de vous."}
                  </span>
                </p>
              )}
              {statut === "CLOSED" && (
                <p className="rounded-xl bg-stone-800 px-5 py-3 text-sm">Alerte clôturée par la sécurité.</p>
              )}
              {statut === "ACTIVE" && (
                <Button variant="outline" className="border-red-400 text-red-200 hover:bg-red-900" onClick={cancelAlert}>
                  <X className="mr-1.5 h-4 w-4" /> Annuler (fausse alerte)
                </Button>
              )}
              {statut !== "ACTIVE" && (
                <Button variant="outline" className="border-red-400 text-red-200 hover:bg-red-900" onClick={() => setAlertId(null)}>
                  Fermer l&apos;écran
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
