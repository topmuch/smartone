"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Flame, Hand, Loader2, ShieldCheck, Siren, Stethoscope, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SOS_TYPE_LABELS } from "@/lib/constants";

type SosStatut = "ACTIVE" | "TAKEN" | "CLOSED";
type SosType = "SANTE" | "DISCRET" | "AGRESSION" | "INCENDIE";

const SOS_CHOICES: { type: SosType; icon: React.ComponentType<{ className?: string }>; description: string }[] = [
  { type: "SANTE", icon: Stethoscope, description: "Malaise, urgence médicale — médecin de garde alerté" },
  { type: "DISCRET", icon: Hand, description: "Alerte silencieuse, sans son ni vibration (sous contrainte)" },
  { type: "AGRESSION", icon: Siren, description: "Tentative d'intrusion, agression — sécurité immédiate" },
  { type: "INCENDIE", icon: Flame, description: "Début de feu — sécurité + voisins alertés" },
];

/**
 * Bouton SOS V3 : appui long de 3 secondes, choix du type d'urgence
 * (santé / discret / agression / incendie), envoi de la position exacte
 * (GPS navigateur réel si autorisé + villa).
 */
export function SosButton() {
  const [holdProgress, setHoldProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [triggeredType, setTriggeredType] = useState<SosType | null>(null);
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
    if (triggering || alertId || choosing) return;
    setHolding(true);
    setHoldProgress(0);
    const start = Date.now();
    timerRef.current = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / 3000) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        stopHold();
        setChoosing(true);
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

  /** Position exacte réelle : GPS du navigateur si autorisé. */
  function getGps(): Promise<{ lat: number; lng: number } | null> {
    return new Promise((resolve) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { timeout: 4000, maximumAge: 60_000 }
      );
    });
  }

  async function trigger(type: SosType) {
    setChoosing(false);
    setTriggering(true);
    setTriggeredType(type);
    try {
      const gps = type === "DISCRET" ? await getGps() : await getGps();
      const res = await fetch("/api/app/sos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, gps }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Impossible d'envoyer l'alerte SOS");
        setTriggeredType(null);
        return;
      }
      setAlertId(data.id);
      setStatut("ACTIVE");
      setPrisEnChargePar(null);
      if (type !== "DISCRET") navigator.vibrate?.([200, 100, 200, 100, 200]);
      toast.success(type === "DISCRET" ? "SOS discret envoyé — aucun son n'a été émis" : `${SOS_TYPE_LABELS[type]} envoyé`);
    } finally {
      setTriggering(false);
    }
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
    setTriggeredType(null);
  }

  return (
    <>
      <button
        type="button"
        aria-label="Bouton SOS — maintenir 3 secondes"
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
          <AlertTriangle className="h-6 w-6" /> SOS
        </span>
        <span className="relative z-10 mt-0.5 text-[11px] font-medium opacity-90">
          {holding ? "Continuez de maintenir…" : "Maintenir 3 secondes — santé, discret, agression, incendie"}
        </span>
      </button>

      {/* Choix du type d'urgence */}
      {choosing && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-red-950/95 p-6">
          <h2 className="text-xl font-black text-white">Quel type d&apos;urgence ?</h2>
          <div className="flex w-full max-w-sm flex-col gap-2">
            {SOS_CHOICES.map((choice) => {
              const Icon = choice.icon;
              return (
                <button
                  key={choice.type}
                  onClick={() => trigger(choice.type)}
                  className="flex items-center gap-3 rounded-xl border border-red-800 bg-red-900/80 p-3 text-left text-white transition-colors hover:bg-red-800"
                >
                  <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-bold">{SOS_TYPE_LABELS[choice.type]}</span>
                    <span className="block text-xs text-red-100">{choice.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Button variant="outline" className="border-red-400 text-red-200 hover:bg-red-900" onClick={() => setChoosing(false)}>
            <X className="mr-1.5 h-4 w-4" /> Annuler
          </Button>
        </div>
      )}

      {/* Écran d'alerte en cours */}
      {(triggering || alertId) && (
        <div
          className={cn(
            "fixed inset-0 z-[60] flex flex-col items-center justify-center gap-6 p-6 text-center",
            triggeredType === "DISCRET" ? "bg-stone-950/97 text-white" : "bg-red-950/97 text-white"
          )}
        >
          <AlertTriangle className={cn("h-16 w-16", triggeredType === "DISCRET" ? "text-stone-400" : "animate-pulse text-red-400")} />
          {triggering ? (
            <p className="text-lg font-semibold">Envoi de l&apos;alerte…</p>
          ) : (
            <>
              <h2 className="text-2xl font-black tracking-wide">
                {triggeredType === "DISCRET" ? "SOS DISCRET ENVOYÉ" : "ALERTE SOS ENVOYÉE"}
              </h2>
              <p className="max-w-sm text-sm text-stone-100">
                {triggeredType === "DISCRET"
                  ? "Aucun son ni vibration n'a été émis. La sécurité de la résidence a reçu votre position exacte et vous contactera discrètement."
                  : "La sécurité de la résidence, le médecin de garde (SOS santé) et les membres principaux de votre maison ont été notifiés avec votre position exacte."}
              </p>
              {statut === "ACTIVE" && (
                <p className="flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-3 text-sm font-semibold">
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
