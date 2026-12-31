"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SOS_TYPE_LABELS } from "@/lib/constants";
import { formatDateTime } from "@/lib/utils";

type RapportDto = {
  entrees: number;
  sorties: number;
  ouverturesPortailDistance: number;
  vehiculesReconnus: number;
  vehiculesInconnus: number;
  incidents: number;
  alertes: number;
  alertesTraitees: number;
  sosTotal: number;
  sosParType: Record<string, number>;
  tempsMoyenPriseEnChargeMin: number | null;
};
type EvenementDto = { id: string; type: string; plate: string | null; position: string | null; detail: string | null; statut: string; handledByName: string | null; createdAt: string };
type SosDto = { id: string; type: string; position: string | null; statut: string; prisEnChargePar: string | null; prisEnChargeAt: string | null; createdAt: string };

const TYPE_LABELS: Record<string, string> = {
  VEHICULE_RECONNU: "Véhicule reconnu",
  VEHICULE_INCONNU: "Véhicule inconnu",
  INCIDENT: "Incident",
};

const MONTHS = Array.from({ length: 6 }, (_, i) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - i);
  return { value: d.toISOString().slice(0, 7), label: d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) };
});

export function SecurityManagerClient() {
  const [month, setMonth] = useState(MONTHS[0]?.value ?? new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<{ rapport: RapportDto; evenements: EvenementDto[]; sos: SosDto[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [seuil, setSeuil] = useState<number | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/manager/security?month=${month}`, { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  // Seuil d'invités par événement (modifiable par le syndic).
  useEffect(() => {
    fetch("/api/manager/residence-seuil", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { seuil?: number } | null) => setSeuil(j?.seuil ?? null))
      .catch(() => undefined);
  }, []);

  async function enregistrerSeuil(v: number) {
    setSeuil(v);
    const res = await fetch("/api/manager/residence-seuil", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seuil: v }),
    });
    const json = (await res.json().catch(() => null)) as { error?: string; seuil?: number } | null;
    if (!res.ok || json?.error) {
      toast.error(json?.error ?? "Enregistrement impossible");
      return;
    }
    toast.success(`Seuil enregistré : le syndic est alerté au-delà de ${json?.seuil} invités par événement.`);
  }

  async function markHandled(e: EvenementDto) {
    setBusy(e.id);
    const res = await fetch("/api/manager/security", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: e.id }),
    });
    const json = await res.json();
    if (!res.ok) toast.error(json.error ?? "Impossible");
    else {
      toast.success("Alerte marquée traitée");
      await load();
    }
    setBusy(null);
  }

  function downloadRapport() {
    if (!data) return;
    const lines = [
      `Rapport sécurité SmartOne — ${month}`,
      `Entrées : ${data.rapport.entrees}`,
      `Sorties : ${data.rapport.sorties}`,
      `Ouvertures portail à distance : ${data.rapport.ouverturesPortailDistance}`,
      `Véhicules reconnus : ${data.rapport.vehiculesReconnus}`,
      `Véhicules inconnus : ${data.rapport.vehiculesInconnus}`,
      `Alertes : ${data.rapport.alertes} (traitées : ${data.rapport.alertesTraitees})`,
      `Incidents : ${data.rapport.incidents}`,
      `SOS total : ${data.rapport.sosTotal}`,
      ...Object.entries(data.rapport.sosParType).map(([t, n]) => `  ${SOS_TYPE_LABELS[t] ?? t} : ${n}`),
      `Temps moyen de prise en charge : ${data.rapport.tempsMoyenPriseEnChargeMin ?? "—"} min`,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rapport-securite-${month}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const r = data.rapport;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Sécurité — rapport mensuel auto</h1>
          <p className="text-sm text-muted-foreground">Entrées, incidents, véhicules, temps moyen de prise en charge</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="w-[190px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={downloadRapport}>
            <Download className="mr-1.5 h-4 w-4" /> Exporter
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Entrées du mois</p>
            <p className="text-2xl font-bold">{r.entrees}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Véhicules reconnus / inconnus</p>
            <p className="text-2xl font-bold">
              {r.vehiculesReconnus} <span className="text-sm font-medium text-muted-foreground">/ {r.vehiculesInconnus}</span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Alertes (traitées)</p>
            <p className="text-2xl font-bold">
              {r.alertes} <span className="text-sm font-medium text-muted-foreground">({r.alertesTraitees})</span>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Temps moyen SOS</p>
            <p className="text-2xl font-bold">{r.tempsMoyenPriseEnChargeMin != null ? `${r.tempsMoyenPriseEnChargeMin} min` : "—"}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Détail SOS du mois ({r.sosTotal})</CardTitle>
          <CardDescription>
            {Object.entries(r.sosParType).length > 0
              ? Object.entries(r.sosParType).map(([t, n]) => `${SOS_TYPE_LABELS[t] ?? t} : ${n}`).join(" · ")
              : "Aucun SOS ce mois-ci"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5">
          {data.sos.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-100 px-3 py-2 text-sm">
              <span className="font-medium">{SOS_TYPE_LABELS[s.type] ?? s.type}{s.position ? ` — ${s.position}` : ""}</span>
              <span className="text-xs text-muted-foreground">
                {s.statut === "TAKEN" ? `Pris en charge ${s.prisEnChargeAt ? formatDateTime(s.prisEnChargeAt) : ""}` : s.statut === "CLOSED" ? "Clôturé" : "Sans prise en charge"} · {formatDateTime(s.createdAt)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Événements sécurité</CardTitle>
          <CardDescription>Véhicules, alertes 2h, incidents — marquez les alertes traitées</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.evenements.length === 0 && <p className="text-sm text-muted-foreground">Aucun événement ce mois-ci.</p>}
          {data.evenements.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-100 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${e.statut === "ALERTE" ? "bg-amber-100 text-amber-800" : e.statut === "TRAITE" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>
                    {e.statut === "ALERTE" ? "ALERTE" : e.statut === "TRAITE" ? "TRAITE" : "INFO"}
                  </span>{" "}
                  {TYPE_LABELS[e.type] ?? e.type} {e.plate ? `— ${e.plate}` : ""}
                </p>
                <p className="text-xs text-muted-foreground">{e.detail ?? e.position ?? ""} · {formatDateTime(e.createdAt)}{e.handledByName ? ` · par ${e.handledByName}` : ""}</p>
              </div>
              {e.statut === "ALERTE" && (
                <Button size="sm" variant="outline" onClick={() => markHandled(e)} disabled={busy === e.id}>
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Traiter
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Seuil d'invités par événement — alerte automatique au syndic au-delà du seuil */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            Seuil d&apos;invités par événement
          </CardTitle>
          <CardDescription>
            Au-delà de ce nombre d&apos;invités dans un lot d&apos;événement, SmartOne vous alerte automatiquement
            (résident, villa, date, heures, invités et véhicules prévus).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={String(seuil ?? "")} onValueChange={(v) => void enregistrerSeuil(Number(v))}>
              <SelectTrigger className="w-[120px]">
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                {[10, 15, 20, 25, 30, 40, 50, 75, 100].map((v) => (
                  <SelectItem key={v} value={String(v)}>
                    {v} invités
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">Actuel : {seuil ?? "—"} invités par événement</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
