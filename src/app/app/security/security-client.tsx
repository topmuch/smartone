"use client";

import { useCallback, useEffect, useState } from "react";
import { Car, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SOS_TYPE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";

type VehiculeDto = { id: string; plate: string; model: string | null; color: string | null; logementName: string; createdAt: string };
type SecEvenementDto = { id: string; type: string; plate: string | null; position: string | null; detail: string | null; statut: string; createdAt: string };
type SosDto = { id: string; type: string; position: string | null; statut: string; prisEnChargePar: string | null; prisEnChargeAt: string | null; createdAt: string; logementName: string };

const TYPE_BADGES: Record<string, string> = {
  VEHICULE_RECONNU: "bg-emerald-100 text-emerald-800",
  VEHICULE_INCONNU: "bg-amber-100 text-amber-800",
  INCIDENT: "bg-red-100 text-red-700",
};

const TYPE_LABELS: Record<string, string> = {
  VEHICULE_RECONNU: "Véhicule reconnu",
  VEHICULE_INCONNU: "Véhicule inconnu",
  INCIDENT: "Incident",
};

export function SecurityClient() {
  const [data, setData] = useState<{ vehicules: VehiculeDto[]; evenements: SecEvenementDto[]; sos: SosDto[] } | null>(null);
  const [plate, setPlate] = useState("");
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/app/security", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function addVehicle() {
    setBusy("add-vehicle");
    try {
      const res = await fetch("/api/app/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plate, model, color }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(json.alreadyRegistered ? "Plaque déjà enregistrée" : `Véhicule ${json.plate} enregistré — la barrière s'ouvrira automatiquement`);
      setPlate("");
      setModel("");
      setColor("");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function removeVehicle(v: VehiculeDto) {
    setBusy(v.id);
    try {
      const res = await fetch("/api/app/security", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: v.id }),
      });
      const json = await res.json();
      if (!res.ok) toast.error(json.error ?? "Impossible");
      else {
        toast.success("Véhicule retiré");
        await load();
      }
    } finally {
      setBusy(null);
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
        <h1 className="text-xl font-bold text-stone-900">Sécurité avancée</h1>
        <p className="text-sm text-stone-500">Reconnaissance plaque, véhicules inconnus, SOS V3 avec position exacte</p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Car className="h-4 w-4" /> Mes véhicules
          </CardTitle>
          <CardDescription>
            Enregistrez vos plaques : à l'entrée, la barrière s'ouvre automatiquement dès que le gardien scanne votre voiture. Les véhicules inconnus stationnés plus de 2h déclenchent une alerte.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.vehicules.map((v) => (
            <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50/60 p-2.5">
              <div className="min-w-0">
                <p className="font-medium text-stone-900">
                  <span className="font-mono tracking-wider">{v.plate}</span>
                  {v.color ? ` — ${v.color}` : ""}
                  {v.model ? ` · ${v.model}` : ""}
                </p>
                <p className="text-xs text-stone-500">{v.logementName}</p>
              </div>
              <Button size="icon" variant="ghost" onClick={() => removeVehicle(v)} disabled={busy === v.id} aria-label="Retirer">
                <Trash2 className="h-4 w-4 text-red-500" />
              </Button>
            </div>
          ))}

          <div className="flex flex-col gap-2 rounded-lg border border-dashed border-stone-300 p-3 sm:flex-row">
            <Input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="DK-1234-AB" className="font-mono sm:w-40" />
            <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="Modèle (ex : Toyota)" className="flex-1" />
            <Input value={color} onChange={(e) => setColor(e.target.value)} placeholder="Couleur" className="sm:w-32" />
            <Button onClick={addVehicle} disabled={busy === "add-vehicle" || plate.trim().length < 4} className="bg-emerald-800 hover:bg-emerald-900">
              {busy === "add-vehicle" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ajouter
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" /> Activité sécurité
          </CardTitle>
          <CardDescription>Derniers événements sécurité de la résidence et de vos logements</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.evenements.length === 0 && <p className="text-sm text-stone-500">Aucun événement enregistré.</p>}
          {data.evenements.map((e) => (
            <div key={e.id} className="flex items-start justify-between gap-2 rounded-lg border border-stone-100 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TYPE_BADGES[e.type] ?? "bg-stone-100"}`}>
                    {TYPE_LABELS[e.type] ?? e.type}
                  </span>{" "}
                  {e.plate ?? ""}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">{e.detail ?? e.position ?? ""}</p>
              </div>
              <span className="shrink-0 text-xs text-stone-400">{formatDateTime(e.createdAt)}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Mes alertes SOS</CardTitle>
          <CardDescription>SOS V3 : santé, discret, agression, incendie — avec position exacte</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.sos.length === 0 && <p className="text-sm text-stone-500">Aucune alerte SOS déclenchée.</p>}
          {data.sos.map((s) => (
            <div key={s.id} className="flex items-start justify-between gap-2 rounded-lg border border-stone-100 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-stone-800">{SOS_TYPE_LABELS[s.type] ?? s.type} — {s.logementName}</p>
                <p className="text-xs text-stone-500">
                  {s.statut === "ACTIVE"
                    ? "En attente de prise en charge"
                    : s.statut === "TAKEN"
                      ? `Pris en charge par ${s.prisEnChargePar ?? "—"}`
                      : "Clôturée"}
                  {s.position ? ` · ${s.position}` : ""}
                </p>
              </div>
              <span className="shrink-0 text-xs text-stone-400">{formatDateTime(s.createdAt)}</span>
            </div>
          ))}
          <p className="mt-1 text-xs text-stone-400">
            Le bouton SOS se trouve en bas de l'accueil : appui long 3 secondes, puis choisissez le type d'urgence.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
