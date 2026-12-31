"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Camera,
  Download,
  FileCheck2,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type ScanRow = {
  id: string;
  org: { id: string; name: string; type: string } | null;
  unite: string | null;
  direction: string;
  sujetType: string;
  personName: string;
  scannerName: string | null;
  method: string;
  result: string;
  reason: string | null;
  selfieUrl: string | null;
  gps: { lat: number; lng: number; ok: boolean | null } | null;
  serverTime: string;
};

type OrgRow = { id: string; name: string; type: string; status: string };

type FraudData = {
  refused: { id: string; personName: string; org: string | null; reason: string | null; gps: { lat: number; lng: number } | null; serverTime: string }[];
  multiLocation: { uniteName: string | null; orgName: string | null; ecartKm: number; scans: number }[];
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { timeZone: "Africa/Dakar", dateStyle: "short", timeStyle: "short" });

export default function ScansClient() {
  const [orgId, setOrgId] = useState("all");
  const [direction, setDirection] = useState("all");
  const [result, setResult] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ scans: ScanRow[]; orgs: OrgRow[]; total: number; pages: number } | null>(null);
  const [fraud, setFraud] = useState<FraudData | null>(null);
  const [loading, setLoading] = useState(true);
  const [integrityBusy, setIntegrityBusy] = useState(false);
  const [integrity, setIntegrity] = useState<{ intact: boolean; total: number } | null>(null);

  const query = useCallback(
    (p: number) => {
      const params = new URLSearchParams();
      if (orgId !== "all") params.set("orgId", orgId);
      if (direction !== "all") params.set("direction", direction);
      if (result !== "all") params.set("result", result);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (q.trim()) params.set("q", q.trim());
      params.set("page", String(p));
      return params.toString();
    },
    [orgId, direction, result, from, to, q]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/superadmin/scans?${query(page)}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json) setData(json);
      else toast.error(json?.error ?? "Chargement impossible");
    } finally {
      setLoading(false);
    }
  }, [query, page]);

  const loadFraud = useCallback(async () => {
    const res = await fetch("/api/superadmin/scans/fraud");
    const json = await res.json().catch(() => null);
    if (res.ok && json) setFraud(json);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    void loadFraud();
  }, [loadFraud]);

  async function verifyIntegrity() {
    if (orgId === "all") {
      toast.error("Choisissez d'abord une organisation pour vérifier sa chaîne d'intégrité");
      return;
    }
    setIntegrityBusy(true);
    try {
      const res = await fetch(`/api/superadmin/scans/integrity?organisationId=${orgId}`);
      const json = await res.json().catch(() => null);
      if (res.ok && json) {
        setIntegrity(json);
        toast.success(json.intact ? `Chaîne INTACTE — ${json.total} scans scellés` : `Chaîne COMPROMISE au scan #${json.brokenAt}`);
      } else toast.error(json?.error ?? "Vérification impossible");
    } finally {
      setIntegrityBusy(false);
    }
  }

  const exportParams = query(page);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Journal des scans — supervision</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tous les scans des 3 produits en temps réel, avec selfie, GPS et vérification d&apos;intégrité.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="h-10 gap-2" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" /> Rafraîchir
          </Button>
          <Button
            variant="outline"
            className="h-10 gap-2"
            onClick={() => window.open(`/api/superadmin/scans/export?${exportParams}`, "_blank")}
          >
            <Download className="size-4" aria-hidden="true" /> PDF officiel
          </Button>
        </div>
      </div>

      {/* Filtres */}
      <Card className="py-4">
        <CardContent className="grid gap-2 px-4 md:grid-cols-3 xl:grid-cols-6">
          <Select value={orgId} onValueChange={(v) => { setOrgId(v); setPage(1); setIntegrity(null); }}>
            <SelectTrigger aria-label="Organisation"><SelectValue placeholder="Organisation" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes les organisations</SelectItem>
              {(data?.orgs ?? []).map((o) => (
                <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={direction} onValueChange={(v) => { setDirection(v); setPage(1); }}>
            <SelectTrigger aria-label="Sens"><SelectValue placeholder="Sens" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les sens</SelectItem>
              <SelectItem value="ENTRY">Entrées</SelectItem>
              <SelectItem value="EXIT">Sorties</SelectItem>
              <SelectItem value="CANTINE">Cantine</SelectItem>
              <SelectItem value="BUS">Bus</SelectItem>
            </SelectContent>
          </Select>
          <Select value={result} onValueChange={(v) => { setResult(v); setPage(1); }}>
            <SelectTrigger aria-label="Résultat"><SelectValue placeholder="Résultat" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les résultats</SelectItem>
              <SelectItem value="ACCEPTED">Acceptés</SelectItem>
              <SelectItem value="REFUSED">Refusés</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label="Du" />
          <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label="Au" />
          <div className="flex gap-2">
            <Input placeholder="Nom ou ID…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Recherche" />
            <Button variant="outline" className="shrink-0 gap-1.5" onClick={() => void verifyIntegrity()} disabled={integrityBusy} title="Vérifier la chaîne de hash de l'organisation choisie">
              {integrityBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileCheck2 className="size-4" aria-hidden="true" />}
              Intégrité
            </Button>
          </div>
        </CardContent>
      </Card>

      {integrity ? (
        <Card className={integrity.intact ? "border-emerald-300 bg-emerald-50/60 py-3" : "border-red-300 bg-red-50 py-3"}>
          <CardContent className="flex items-center gap-2 px-4 text-sm font-semibold">
            {integrity.intact ? (
              <><ShieldCheck className="size-4 text-emerald-700" aria-hidden="true" /> Chaîne d&apos;intégrité INTACTE — {integrity.total} scans scellés par hash SHA-256.</>
            ) : (
              <><ShieldAlert className="size-4 text-red-700" aria-hidden="true" /> Chaîne COMPROMISE — falsification détectée dans les {integrity.total} scans scellés.</>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Détection de fraude */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="h-4.5 w-4.5 text-amber-600" aria-hidden="true" />
            Détection de fraude — dernières 24 h
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-4">
          {fraud && fraud.multiLocation.length > 0 ? (
            <div className="space-y-2">
              {fraud.multiLocation.map((m, i) => (
                <div key={i} className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
                  <p className="font-bold text-red-900">QR suspecté copié : {m.uniteName ?? "—"} ({m.orgName ?? "—"})</p>
                  <p className="text-xs text-red-800">Scanné à {m.ecartKm} km d&apos;écart en 24 h — {m.scans} scans. Vérifiez le QR mural.</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Aucun QR scanné à deux endroits éloignés.</p>
          )}
          {fraud && fraud.refused.length > 0 ? (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Refus récents ({fraud.refused.length}) :</p>
              <div className="flex flex-wrap gap-1.5">
                {fraud.refused.slice(0, 12).map((r) => (
                  <Badge key={r.id} variant="destructive" className="text-[11px]">
                    {r.personName.slice(0, 18)} · {r.reason ?? "refus"} · {r.org ?? ""}
                  </Badge>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Aucun refus en 24 h.</p>
          )}
        </CardContent>
      </Card>

      {/* Journal */}
      <Card className="py-4">
        <CardHeader className="px-4 pb-1">
          <CardTitle className="text-base">
            Journal {data ? `— ${data.total} scan(s)` : ""} {data && data.pages > 1 ? `· page ${page}/${data.pages}` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          {!data ? (
            <p className="text-sm text-muted-foreground">Chargement…</p>
          ) : data.scans.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun scan pour ces filtres.</p>
          ) : (
            <div className="space-y-2">
              {data.scans.map((s) => (
                <div key={s.id} className="flex items-start gap-3 rounded-xl border bg-white p-2.5">
                  {s.selfieUrl ? (
                    // Preuve selfie (dataURL) — vignette 40px.
                    <img src={s.selfieUrl} alt={`Selfie de ${s.personName}`} className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-stone-200" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
                      <Camera className="size-4" aria-hidden="true" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <p className="text-sm font-bold text-stone-900">{s.personName}</p>
                      <Badge variant="outline" className="text-[10px]">{s.direction}</Badge>
                      {s.result === "ACCEPTED" ? (
                        <Badge className="bg-emerald-600 text-[10px]">Accepté</Badge>
                      ) : (
                        <Badge variant="destructive" className="text-[10px]">Refusé {s.reason ? `· ${s.reason}` : ""}</Badge>
                      )}
                      <Badge variant="secondary" className="text-[10px]">{s.method}</Badge>
                      <span className="text-[11px] text-muted-foreground">{fmt(s.serverTime)}</span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {s.org?.name ?? "—"}{s.unite ? ` · ${s.unite}` : ""}{s.scannerName ? ` · scanné par ${s.scannerName}` : ""}
                    </p>
                  </div>
                  {s.gps ? (
                    <span
                      className={cn("flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold", s.gps.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}
                      title={`GPS : ${s.gps.lat.toFixed(5)}, ${s.gps.lng.toFixed(5)}`}
                    >
                      <MapPin className="size-3" aria-hidden="true" />
                      {s.gps.ok ? "GPS OK" : "Hors zone"}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {data && data.pages > 1 ? (
            <div className="mt-3 flex items-center justify-between">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Précédent</Button>
              <span className="text-xs text-muted-foreground">Page {page} / {data.pages}</span>
              <Button variant="outline" size="sm" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Suivant</Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
