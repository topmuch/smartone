"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlarmSmoke,
  Camera,
  Droplets,
  DoorClosed,
  DoorOpen,
  Lightbulb,
  Loader2,
  Lock,
  LockOpen,
  Snowflake,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MAISON_DEVICE_LABELS, MAISON_SOURCE_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

type DeviceDto = { id: string; type: string; name: string; state: string; updatedAt: string };
type EventDto = { id: string; deviceType: string | null; action: string; source: string; userName: string | null; detail: string | null; createdAt: string };
type PresenceDto = { name: string; status: string; photo: string | null };

type MaisonData = {
  logementId: string;
  logementName: string;
  absenceActive: boolean;
  proposeAbsent: boolean;
  devices: DeviceDto[];
  events: EventDto[];
  presence: PresenceDto[];
};

const DEVICE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  PORTE: DoorClosed,
  PORTAIL: DoorOpen,
  ALARME: AlarmSmoke,
  CAMERA: Camera,
  CLIM: Snowflake,
  EAU: Droplets,
  LUMIERES: Lightbulb,
};

const STATE_STYLES: Record<string, string> = {
  VERROUILLEE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  OUVERTE: "bg-amber-50 text-amber-800 border-amber-200",
  FERME: "bg-emerald-50 text-emerald-800 border-emerald-200",
  OUVERT: "bg-amber-50 text-amber-800 border-amber-200",
  ACTIVEE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  DESACTIVEE: "bg-stone-100 text-stone-600 border-stone-200",
  EN_LIGNE: "bg-emerald-50 text-emerald-800 border-emerald-200",
  HORS_LIGNE: "bg-red-50 text-red-700 border-red-200",
  ALLUMEE: "bg-sky-50 text-sky-800 border-sky-200",
  ETEINTE: "bg-stone-100 text-stone-600 border-stone-200",
  COUPEE: "bg-red-50 text-red-700 border-red-200",
  ALLUMEES: "bg-sky-50 text-sky-800 border-sky-200",
  ETEINTES: "bg-stone-100 text-stone-600 border-stone-200",
};

const STATE_LABELS: Record<string, string> = {
  VERROUILLEE: "Verrouillée",
  OUVERTE: "Ouverte",
  FERME: "Fermé",
  OUVERT: "Ouvert",
  ACTIVEE: "Activée",
  DESACTIVEE: "Désactivée",
  EN_LIGNE: "En ligne",
  HORS_LIGNE: "Hors ligne",
  ALLUMEE: "Allumée",
  ETEINTE: "Éteinte",
  COUPEE: "Coupée",
  ALLUMEES: "Allumées",
  ETEINTES: "Éteintes",
};

function stateToggleLabel(device: DeviceDto): string {
  if (device.type === "PORTE") return device.state === "OUVERTE" ? "Verrouiller" : "Déverrouiller";
  if (device.type === "PORTAIL") return device.state === "OUVERT" ? "Fermer le portail" : "Ouvrir le portail";
  if (device.type === "ALARME") return device.state === "ACTIVEE" ? "Désactiver l'alarme" : "Activer l'alarme";
  if (device.type === "EAU") return device.state === "COUPEE" ? "Réouvrir l'eau" : "Couper l'eau";
  if (device.type === "CAMERA") return device.state === "EN_LIGNE" ? "Mettre hors ligne" : "Remettre en ligne";
  if (device.type === "CLIM") return device.state === "ALLUMEE" ? "Éteindre" : "Allumer";
  return device.state === "ETEINTES" ? "Allumer" : "Éteindre";
}

export function MaisonClient() {
  const [data, setData] = useState<MaisonData | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/app/maison", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? "Erreur de chargement");
      return;
    }
    setData(json);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function toggle(device: DeviceDto, detail?: string) {
    setBusyId(device.id);
    try {
      const res = await fetch("/api/app/maison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", deviceId: device.id, detail }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Action impossible");
        return;
      }
      toast.success(`${MAISON_DEVICE_LABELS[device.type] ?? device.name} : ${STATE_LABELS[json.device.state] ?? json.device.state}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleModeAbsent(activate: boolean) {
    setBusyMode(true);
    try {
      const res = await fetch("/api/app/maison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mode-absent", activate, logementId: data?.logementId }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Action impossible");
        return;
      }
      toast.success(activate ? "Mode Absent activé : maison sécurisée" : "Mode Absent désactivé");
      await load();
    } finally {
      setBusyMode(false);
    }
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-stone-900">Maison intelligente</h1>
        <p className="text-sm text-stone-500">{data.logementName} — contrôle direct depuis le QR Maison</p>
      </div>

      {data.proposeAbsent && (
        <Card className="border-amber-300 bg-amber-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-base text-amber-900">Tout le monde est sorti</CardTitle>
            <CardDescription className="text-amber-800">
              Activer alarme + couper clim + fermer l'eau ? Un seul clic sécurise votre villa.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              onClick={() => toggleModeAbsent(true)}
              disabled={busyMode}
              className="w-full bg-emerald-800 hover:bg-emerald-900"
            >
              {busyMode ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              Activer le Mode Absent V3
            </Button>
          </CardContent>
        </Card>
      )}

      {data.absenceActive && (
        <Card className="border-red-300 bg-red-50">
          <CardContent className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-red-900">Mode Absent actif</p>
              <p className="text-sm text-red-800">Alarme armée, eau coupée, clim éteinte. Toute entrée déclenche une alerte.</p>
            </div>
            <Button variant="outline" onClick={() => toggleModeAbsent(false)} disabled={busyMode} className="border-red-300 text-red-800">
              {busyMode ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />}
              Je suis rentré
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">État maison en direct</CardTitle>
          <CardDescription>Porte, alarme, caméra, clim, eau — actualisé toutes les 30 s</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {data.devices.map((device) => {
            const Icon = DEVICE_ICONS[device.type] ?? DoorClosed;
            return (
              <div
                key={device.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border p-3",
                  STATE_STYLES[device.state] ?? "border-stone-200"
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{MAISON_DEVICE_LABELS[device.type] ?? device.name}</p>
                    <p className="text-xs opacity-80">{STATE_LABELS[device.state] ?? device.state}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => toggle(device)}
                  disabled={busyId === device.id}
                  className="shrink-0 bg-white/70"
                >
                  {busyId === device.id ? <Loader2 className="h-4 w-4 animate-spin" /> : stateToggleLabel(device)}
                </Button>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Historique d'accès maison</CardTitle>
          <CardDescription>Qui a ouvert, quand, avec quel QR</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.events.length === 0 && <p className="text-sm text-stone-500">Aucun événement enregistré pour l'instant.</p>}
          {data.events.map((e) => (
            <div key={e.id} className="flex items-start justify-between gap-3 rounded-lg border border-stone-100 bg-stone-50/60 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-stone-800">
                  {MAISON_DEVICE_LABELS[e.deviceType ?? ""] ?? "Maison"} — {e.detail || e.action.replaceAll("_", " ").toLowerCase()}
                </p>
                <p className="text-xs text-stone-500">
                  {e.userName ?? "—"} · {MAISON_SOURCE_LABELS[e.source] ?? e.source} · {formatDateTime(e.createdAt)}
                </p>
              </div>
            </div>
          ))}
          <Button asChild variant="outline" size="sm" className="mt-1 w-fit">
            <Link href="/app/house">Historique complet des scans guérite</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
