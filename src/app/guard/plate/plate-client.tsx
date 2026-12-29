"use client";

import { useCallback, useEffect, useState } from "react";
import { Car, Loader2, ScanLine, ShieldCheck, ShieldX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatDateTime } from "@/lib/utils";

type ResultDto = {
  ok: boolean;
  recognized: boolean;
  plate: string;
  owner?: string;
  logement?: string;
  model?: string;
  color?: string;
  message: string;
};
type EvenementDto = { id: string; type: string; plate: string | null; position: string | null; detail: string | null; statut: string; createdAt: string };

const POSITIONS = ["Barrière principale", "Barrière nord", "Parking visiteurs", "Allée centrale", "Parking sous-sol"];

export function PlateClient({ residenceName }: { residenceName: string }) {
  const [plate, setPlate] = useState("");
  const [position, setPosition] = useState(POSITIONS[0]);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ResultDto | null>(null);
  const [history, setHistory] = useState<EvenementDto[]>([]);

  const loadHistory = useCallback(async () => {
    const res = await fetch("/api/guard/plate", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setHistory(json.evenements ?? []);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function checkPlate() {
    if (plate.trim().length < 4) return;
    setChecking(true);
    setResult(null);
    try {
      const res = await fetch("/api/guard/plate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plate, position }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Erreur");
        return;
      }
      setResult(json);
      await loadHistory();
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-bold text-emerald-50">Reconnaissance plaque — {residenceName}</h1>
        <p className="text-sm text-emerald-100/70">
          Saisissez la plaque lue sur le véhicule : si elle est enregistrée, la barrière s&apos;ouvre automatiquement.
        </p>
      </div>

      <Card className="border-white/10 bg-white/5">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base text-emerald-50">
            <Car className="h-4 w-4" /> Contrôle à la barrière
          </CardTitle>
          <CardDescription className="text-emerald-100/70">Format DK-1234-AB (les tirets sont ajoutés automatiquement)</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Input
            value={plate}
            onChange={(e) => setPlate(e.target.value.toUpperCase())}
            placeholder="DK-1234-AB"
            className="border-white/20 bg-white/10 font-mono text-lg tracking-widest text-white placeholder:text-emerald-100/40"
            onKeyDown={(e) => e.key === "Enter" && checkPlate()}
          />
          <Select value={position} onValueChange={setPosition}>
            <SelectTrigger className="border-white/20 bg-white/10 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POSITIONS.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={checkPlate} disabled={checking || plate.trim().length < 4} className="bg-amber-400 text-emerald-950 hover:bg-amber-300">
            {checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ScanLine className="mr-1.5 h-4 w-4" />} Vérifier la plaque
          </Button>

          {result && (
            <div
              className={cn(
                "mt-2 flex items-start gap-3 rounded-xl border p-3",
                result.recognized ? "border-emerald-400/40 bg-emerald-400/10" : "border-amber-400/40 bg-amber-400/10"
              )}
            >
              {result.recognized ? (
                <ShieldCheck className="h-6 w-6 shrink-0 text-emerald-300" />
              ) : (
                <ShieldX className="h-6 w-6 shrink-0 text-amber-300" />
              )}
              <div className="min-w-0 text-sm">
                <p className={cn("font-bold", result.recognized ? "text-emerald-200" : "text-amber-200")}>
                  {result.recognized ? "BARRIÈRE OUVERTE" : "PLAQUE NON ENREGISTRÉE"}
                </p>
                <p className="text-emerald-100/85">{result.message}</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-white/10 bg-white/5">
        <CardHeader className="pb-3">
          <CardTitle className="text-base text-emerald-50">Derniers contrôles</CardTitle>
          <CardDescription className="text-emerald-100/70">Un véhicule inconnu stationné plus de 2h remonte automatiquement une alerte au syndic</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5">
          {history.length === 0 && <p className="text-sm text-emerald-100/60">Aucun contrôle pour l'instant.</p>}
          {history.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-emerald-50">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs", e.type === "VEHICULE_RECONNU" ? "bg-emerald-400/20 text-emerald-200" : "bg-amber-400/20 text-amber-200")}>
                    {e.type === "VEHICULE_RECONNU" ? "Reconnu" : "Inconnu"}
                  </span>{" "}
                  <span className="font-mono">{e.plate}</span> {e.position ? `· ${e.position}` : ""}
                </p>
                <p className="truncate text-xs text-emerald-100/60">{e.detail}</p>
              </div>
              <span className="shrink-0 text-xs text-emerald-100/50">{formatDateTime(e.createdAt)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
