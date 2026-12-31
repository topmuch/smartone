"use client";

// ─────────────────────────────────────────────────────────────
// MAIN COURANTE NUMÉRIQUE — journal d'audit du syndic.
// Chaque scan à la guérite enregistre automatiquement : l'heure,
// l'identité du visiteur, le logement hôte (résident) et le gardien ayant
// validé l'entrée. Filtres : date, sens, résultat, logement, gardien, nom.
// Les entrées des visiteurs sans QR enregistrées par le gardien apparaissent
// ici également (scan AUTHORIZED avec le nom du gardien).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Download, LogIn, LogOut, RefreshCw, ScrollText, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { cn, formatDateTime } from "@/lib/utils";

type JournalEntry = {
  id: string;
  heure: string;
  personName: string;
  personType: string;
  direction: string;
  result: string;
  logementName: string;
  hostName: string | null;
  scannedByName: string | null;
};

type JournalData = {
  logements: { id: string; name: string }[];
  gardiens: string[];
  entries: JournalEntry[];
  stats: { total: number; entrees: number; sorties: number; refus: number };
};

const PERSON_TYPE_LABELS: Record<string, string> = {
  MEMBER: "Membre",
  GUEST: "Invité",
  DELIVERY: "Livreur",
  ARTISAN: "Artisan",
};

const PERSONNEL_LABELS: Record<string, string> = {
  STAFF: "Personnel de maison",
  AMENITY: "Espace commun",
  LESSON: "Cours à domicile",
  COMMANDE: "Livraison marketplace",
  EVENT: "Événement",
};

function typeLabel(t: string): string {
  return PERSON_TYPE_LABELS[t] ?? PERSONNEL_LABELS[t] ?? t;
}

export function MainCouranteClient() {
  const [data, setData] = useState<JournalData | null>(null);
  const [loading, setLoading] = useState(true);

  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [direction, setDirection] = useState("all");
  const [result, setResult] = useState("all");
  const [logementId, setLogementId] = useState("all");
  const [gardien, setGardien] = useState("all");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("date", date);
      if (direction !== "all") params.set("direction", direction);
      if (result !== "all") params.set("result", result);
      if (logementId !== "all") params.set("logementId", logementId);
      if (gardien !== "all") params.set("gardien", gardien);
      if (q.trim()) params.set("q", q.trim());
      params.set("limit", "300");
      const res = await fetch(`/api/manager/journal?${params.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as JournalData | null;
      if (res.ok && json) setData(json);
    } catch {
      // Silencieux : réessai au prochain rafraîchissement.
    } finally {
      setLoading(false);
    }
  }, [date, direction, result, logementId, gardien, q]);

  useEffect(() => {
    void load();
  }, [load]);

  function exportCsv() {
    if (!data || data.entries.length === 0) return;
    const head = "Heure;Personne;Type;Sens;Resultat;Logement hote;Proprietaire;Gardien validateur";
    const rows = data.entries.map((e) =>
      [
        formatDateTime(e.heure),
        e.personName,
        typeLabel(e.personType),
        e.direction === "ENTRY" ? "Entree" : "Sortie",
        e.result,
        e.logementName,
        e.hostName ?? "",
        e.scannedByName ?? "",
      ]
        .map((c) => `"${String(c).replaceAll('"', "'")}"`)
        .join(";")
    );
    const blob = new Blob([`\uFEFF${[head, ...rows].join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `main-courante-${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
          <ScrollText className="size-6 text-emerald-700" aria-hidden="true" />
          Main courante numérique
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Journal d&apos;audit : chaque scan enregistre l&apos;heure, l&apos;identité du visiteur, le logement hôte et le
          gardien ayant validé l&apos;entrée.
        </p>
      </div>

      {/* Statistiques du jour filtré */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Mouvements", value: data?.stats.total ?? 0, cls: "text-stone-900" },
          { label: "Entrées", value: data?.stats.entrees ?? 0, cls: "text-emerald-700" },
          { label: "Sorties", value: data?.stats.sorties ?? 0, cls: "text-stone-700" },
          { label: "Refus / expirés", value: data?.stats.refus ?? 0, cls: "text-red-700" },
        ].map((s) => (
          <Card key={s.label} className="py-3">
            <CardContent className="px-4 text-center">
              <p className={cn("text-2xl font-extrabold", s.cls)}>{s.value}</p>
              <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filtres */}
      <Card className="py-4">
        <CardContent className="grid grid-cols-2 gap-3 px-4 lg:grid-cols-6">
          <div className="col-span-2 flex flex-col gap-1.5">
            <Label htmlFor="j-date" className="flex items-center gap-1.5 text-xs">
              <CalendarDays className="size-3.5" aria-hidden="true" /> Journée
            </Label>
            <Input id="j-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Sens</Label>
            <Select value={direction} onValueChange={setDirection}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                <SelectItem value="ENTRY">Entrées</SelectItem>
                <SelectItem value="EXIT">Sorties</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Résultat</Label>
            <Select value={result} onValueChange={setResult}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                <SelectItem value="AUTHORIZED">Autorisés</SelectItem>
                <SelectItem value="DENIED">Refusés</SelectItem>
                <SelectItem value="EXPIRED">Expirés</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Logement</Label>
            <Select value={logementId} onValueChange={setLogementId}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                {(data?.logements ?? []).map((l) => (
                  <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label className="text-xs">Gardien</Label>
            <Select value={gardien} onValueChange={setGardien}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous</SelectItem>
                {(data?.gardiens ?? []).map((g) => (
                  <SelectItem key={g} value={g}>{g}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2 flex flex-col gap-1.5 lg:col-span-1">
            <Label htmlFor="j-q" className="flex items-center gap-1.5 text-xs">
              <Search className="size-3.5" aria-hidden="true" /> Nom
            </Label>
            <Input id="j-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" />
          </div>
          <div className="col-span-2 flex items-end gap-2 lg:col-span-1">
            <Button variant="outline" onClick={() => void load()} disabled={loading} className="h-10 flex-1 gap-1.5">
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              Actualiser
            </Button>
            <Button onClick={exportCsv} disabled={!data || data.entries.length === 0} className="h-10 flex-1 gap-1.5">
              <Download className="size-4" aria-hidden="true" />
              CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Journal */}
      <Card className="py-4">
        <CardContent className="px-4">
          {!data || data.entries.length === 0 ? (
            <p className="rounded-lg border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
              {loading ? "Chargement de la main courante…" : "Aucun mouvement pour ce filtre — changez de journée ou de logement."}
            </p>
          ) : (
            <div className="scroll-slim max-h-[560px] overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-white text-xs uppercase tracking-wide text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-semibold">Heure</th>
                    <th className="py-2 pr-3 font-semibold">Visiteur / personne</th>
                    <th className="py-2 pr-3 font-semibold">Sens</th>
                    <th className="py-2 pr-3 font-semibold">Logement hôte</th>
                    <th className="py-2 pr-3 font-semibold">Gardien</th>
                    <th className="py-2 font-semibold">Résultat</th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => {
                    const entry = e.direction === "ENTRY";
                    return (
                      <tr key={e.id} className="border-b border-stone-100">
                        <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-xs">{formatDateTime(e.heure)}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-stone-900">{e.personName}</p>
                          <p className="text-xs text-muted-foreground">{typeLabel(e.personType)}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold",
                              entry ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-600"
                            )}
                          >
                            {entry ? <LogIn className="size-3" aria-hidden="true" /> : <LogOut className="size-3" aria-hidden="true" />}
                            {entry ? "Entrée" : "Sortie"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-stone-800">{e.logementName}</p>
                          {e.hostName ? <p className="text-xs text-muted-foreground">Hôte : {e.hostName}</p> : null}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-stone-600">{e.scannedByName ?? "—"}</td>
                        <td className="py-2.5"><StatusBadge status={e.result} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
