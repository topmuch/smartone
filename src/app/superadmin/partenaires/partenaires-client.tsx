"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Handshake, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Service = { id: string; category: string; name: string; phone: string; zone: string; specialty: string | null; verified: boolean; commission: number | null };
type Prestataire = { id: string; name: string; photo: string | null; pricePerHour: number; isValidated: boolean; commission: number | null; residenceName: string | null };
type Boutique = { id: string; name: string; residenceName: string | null; commissionRate: number; produits: number; commissions: { total: number; commandes: number; ca: number } };

export default function PartenairesClient() {
  const [data, setData] = useState<{
    services: Service[];
    prestataires: Prestataire[];
    boutiques: Boutique[];
    commissionsTotal: number;
    commandesTotal: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/superadmin/partenaires");
      const json = await res.json().catch(() => null);
      if (res.ok && json) setData(json);
      else toast.error(json?.error ?? "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function update(type: "SERVICE" | "PRESTATAIRE", id: string, patch: { verified?: boolean; commission?: number }) {
    setBusy(true);
    try {
      const res = await fetch("/api/superadmin/partenaires", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, id, ...patch }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) {
        toast.success("Partenaire mis à jour");
        void load();
      } else toast.error(json?.error ?? "Mise à jour impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Partenaires & marketplace</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Valider ou refuser les partenaires (annuaire cité, cours à domicile) et fixer les commissions — 5 %, 10 %…
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge className="bg-emerald-700">
            {data ? `${data.commissionsTotal.toLocaleString("fr-FR")} F de commissions · ${data.commandesTotal} commandes` : "…"}
          </Badge>
          <Button variant="outline" className="gap-2" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" /> Rafraîchir
          </Button>
        </div>
      </div>

      {/* Annuaire de services (Smart Cité) */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="text-base">Annuaire de services — Smart Cité ({data?.services.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 px-4 md:grid-cols-2 xl:grid-cols-3">
          {(data?.services ?? []).map((s) => (
            <div key={s.id} className="rounded-xl border bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{s.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {s.category} · {s.zone}{s.specialty ? ` · ${s.specialty}` : ""}
                  </p>
                </div>
                {s.verified ? <Badge className="bg-emerald-600 text-[10px]">Vérifié</Badge> : <Badge variant="secondary" className="text-[10px]">À valider</Badge>}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Button
                  size="sm"
                  variant={s.verified ? "outline" : "default"}
                  className="h-7 gap-1 text-xs"
                  disabled={busy}
                  onClick={() => void update("SERVICE", s.id, { verified: !s.verified })}
                >
                  {s.verified ? <><XCircle className="size-3" /> Retirer</> : <><CheckCircle2 className="size-3" /> Valider</>}
                </Button>
                <div className="ml-auto flex items-center gap-1">
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    defaultValue={s.commission ?? ""}
                    className="h-7 w-16 text-xs"
                    aria-label={`Commission de ${s.name} (%)`}
                    placeholder="%"
                    onBlur={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      if (v !== undefined && v !== s.commission) void update("SERVICE", s.id, { commission: v });
                    }}
                  />
                  <span className="text-xs text-muted-foreground">% comm.</span>
                </div>
              </div>
            </div>
          ))}
          {(data?.services.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun service dans l&apos;annuaire.</p>
          ) : null}
        </CardContent>
      </Card>

      {/* Prestataires de cours */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="text-base">Prestataires de cours à domicile ({data?.prestataires.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 px-4 md:grid-cols-2 xl:grid-cols-3">
          {(data?.prestataires ?? []).map((p) => (
            <div key={p.id} className="rounded-xl border bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{p.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.residenceName ?? "—"} · {p.pricePerHour.toLocaleString("fr-FR")} F/h
                  </p>
                </div>
                {p.isValidated ? <Badge className="bg-emerald-600 text-[10px]">Validé</Badge> : <Badge variant="secondary" className="text-[10px]">À valider</Badge>}
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Button
                  size="sm"
                  variant={p.isValidated ? "outline" : "default"}
                  className="h-7 gap-1 text-xs"
                  disabled={busy}
                  onClick={() => void update("PRESTATAIRE", p.id, { verified: !p.isValidated })}
                >
                  {p.isValidated ? <><XCircle className="size-3" /> Retirer</> : <><CheckCircle2 className="size-3" /> Valider</>}
                </Button>
                <div className="ml-auto flex items-center gap-1">
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    defaultValue={p.commission ?? ""}
                    className="h-7 w-16 text-xs"
                    aria-label={`Commission de ${p.name} (%)`}
                    placeholder="%"
                    onBlur={(e) => {
                      const v = e.target.value === "" ? undefined : Number(e.target.value);
                      if (v !== undefined && v !== p.commission) void update("PRESTATAIRE", p.id, { commission: v });
                    }}
                  />
                  <span className="text-xs text-muted-foreground">% comm.</span>
                </div>
              </div>
            </div>
          ))}
          {(data?.prestataires.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun prestataire de cours enregistré.</p>
          ) : null}
        </CardContent>
      </Card>

      {/* Boutiques marketplace + commissions */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Handshake className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" /> Boutiques marketplace & commissions
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 px-4">
          {(data?.boutiques ?? []).map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-3 rounded-xl border bg-white p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{b.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {b.residenceName ?? "—"} · {b.produits} produits · commission plateforme {b.commissionRate}%
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-extrabold text-emerald-800">{b.commissions.total.toLocaleString("fr-FR")} F</p>
                <p className="text-[11px] text-muted-foreground">{b.commissions.commandes} commande(s) · CA {b.commissions.ca.toLocaleString("fr-FR")} F</p>
              </div>
            </div>
          ))}
          {(data?.boutiques.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune boutique marketplace enregistrée.</p>
          ) : null}
          <div className="flex items-center gap-2 rounded-xl bg-stone-50 p-3 text-sm font-semibold text-stone-800">
            <Loader2 className={cn("size-4", loading && "animate-spin", !loading && "hidden")} aria-hidden="true" />
            Total commissions plateforme : {(data?.commissionsTotal ?? 0).toLocaleString("fr-FR")} F
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
