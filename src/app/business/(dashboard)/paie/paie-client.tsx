"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Calculator,
  CalendarClock,
  Clock,
  Download,
  FileText,
  Loader2,
  ReceiptText,
  UserRoundX,
  Wallet,
} from "lucide-react";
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
import { cn, formatDate, formatNomPropre } from "@/lib/utils";
import { useBusinessOrg } from "../../use-orgs";

type PeriodeLight = {
  id: string;
  mois: string;
  statut: string;
  createdAt: string;
  employes: number;
  total: number;
};

type LignePaie = {
  employeId: string;
  name: string;
  poste: string | null;
  joursTravailles: number;
  joursAutorises: number;
  retardMinutes: number;
  heuresSupMinutes: number;
  absences: number;
  montantBase: number;
  montantSup: number;
  montantTotal: number;
  pdfUrl: string | null;
};

function minutesEnHeures(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h${String(m).padStart(2, "0")}` : `${m} min`;
}

const MOIS_LABELS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function labelMois(mois: string): string {
  const [y, m] = mois.split("-").map(Number);
  const label = MOIS_LABELS[(m ?? 1) - 1] ?? "";
  return `${label.charAt(0).toUpperCase()}${label.slice(1)} ${y ?? ""}`;
}

export default function PaieClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["PATRON"]);
  const [periodes, setPeriodes] = useState<PeriodeLight[]>([]);
  const [mois, setMois] = useState(() => new Date().toISOString().slice(0, 7));
  const [lignes, setLignes] = useState<LignePaie[]>([]);
  const [recapUrl, setRecapUrl] = useState<string | null>(null);
  const [periodeChargee, setPeriodeChargee] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);

  const loadPeriodes = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/business/paie?orgId=${orgId}`);
      const json = (await res.json().catch(() => null)) as { periodes?: PeriodeLight[] } | null;
      if (res.ok && json?.periodes) setPeriodes(json.periodes);
    } catch {
      toast.error("Chargement des périodes impossible");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  const loadMois = useCallback(async (m: string) => {
    if (!orgId || !m) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/business/paie?orgId=${orgId}&mois=${m}`);
      const json = (await res.json().catch(() => null)) as
        | { periode: { id: string; mois: string; statut: string } | null; lignes?: LignePaie[] }
        | null;
      if (res.ok && json) {
        setLignes(json.lignes ?? []);
        setPeriodeChargee(json.periode ? json.periode.mois : null);
        setRecapUrl(null); // le récap se régénère au calcul
      }
    } catch {
      toast.error("Chargement de la période impossible");
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    void loadPeriodes();
  }, [loadPeriodes]);

  async function calculer() {
    if (!orgId || !mois) return;
    setCalculating(true);
    try {
      const res = await fetch(`/api/business/paie?orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mois }),
      });
      const json = (await res.json().catch(() => null)) as
        | { lignes?: LignePaie[]; pdfUrl?: string; error?: string }
        | null;
      if (!res.ok || !json || json.error) {
        toast.error(json?.error ?? "Calcul impossible");
        return;
      }
      setLignes(json.lignes ?? []);
      setRecapUrl(json.pdfUrl ?? null);
      setPeriodeChargee(mois);
      toast.success(`Paie de ${labelMois(mois)} calculée pour ${json.lignes?.length ?? 0} employé(s)`);
      void loadPeriodes();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setCalculating(false);
    }
  }

  if (orgsLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background p-6">
        <Card className="max-w-md py-6">
          <CardContent className="space-y-2 text-center">
            <ReceiptText className="mx-auto size-10 text-stone-400" aria-hidden="true" />
            <h1 className="text-lg font-bold">Paie — réservée au patron</h1>
            <p className="text-sm text-muted-foreground">
              Le calcul de la paie est accessible uniquement avec le rôle Patron de l&apos;organisation.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const totalCharge = lignes.reduce((sum, l) => sum + l.montantTotal, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-6">
      {/* En-tête — même gabarit que le tableau de bord syndic */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Paie du mois</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {orgs.find((o) => o.id === orgId)?.name} — pointages, heures et montants en FCFA.
          </p>
        </div>
        {orgs.length > 1 ? (
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger aria-label="Changer d'organisation" className="h-11 w-full sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {orgs.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

        {/* Sélection + calcul */}
        <Card className="py-4">
          <CardContent className="space-y-3 px-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="paie-mois">Mois de paie</Label>
                <Input id="paie-mois" type="month" value={mois} onChange={(e) => setMois(e.target.value)} className="h-11" />
              </div>
              <Button onClick={() => void calculer()} disabled={calculating || !mois} className="h-11 gap-2 font-bold">
                {calculating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Calculator className="size-4" aria-hidden="true" />}
                Calculer le mois
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Jours travaillés, retards, heures sup et absences sont calculés au réel depuis le journal de pointage
              (selfie + GPS + QR rotatif). Le calcul peut être relancé autant de fois que nécessaire.
            </p>
            {periodes.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-stone-700">Périodes déjà calculées</p>
                <div className="flex flex-wrap gap-2">
                  {periodes.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setMois(p.mois);
                        void loadMois(p.mois);
                      }}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                        periodeChargee === p.mois
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                      )}
                    >
                      {labelMois(p.mois)} · {p.employes} emp. · {(p.total / 1_000_000).toFixed(2)} M FCFA
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Récap PDF */}
        {recapUrl ? (
          <Card className="border-emerald-200 bg-emerald-50/60 py-3">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4">
              <p className="text-sm font-bold text-emerald-900">
                Récapitulatif {labelMois(periodeChargee ?? mois)} — {lignes.length} employé(s) · {totalCharge.toLocaleString("fr-FR")} FCFA
              </p>
              <a
                href={recapUrl}
                download={`smartone-paie-${periodeChargee ?? mois}.pdf`}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
              >
                <Download className="size-4" aria-hidden="true" />
                Télécharger le PDF récap
              </a>
            </CardContent>
          </Card>
        ) : null}

        {/* Lignes de paie */}
        <section aria-label="Lignes de paie" className="space-y-2">
          <h2 className="text-sm font-bold text-stone-900">
            {periodeChargee ? `Lignes — ${labelMois(periodeChargee)}` : "Lignes de paie"}
          </h2>
          {loading && lignes.length === 0 ? (
            <div className="space-y-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl bg-stone-100" />
              ))}
            </div>
          ) : lignes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-muted-foreground">
              {periodeChargee
                ? "Aucun employé actif sur cette période."
                : "Choisissez un mois puis cliquez sur « Calculer le mois » pour générer la paie au réel."}
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {lignes.map((l) => (
                <Card key={l.employeId} className="py-4">
                  <CardContent className="space-y-2.5 px-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-stone-900">{formatNomPropre(l.name)}</p>
                        <p className="truncate text-xs text-muted-foreground">{l.poste ?? "Sans poste"}</p>
                      </div>
                      <p className="shrink-0 text-base font-extrabold text-emerald-800">
                        {l.montantTotal.toLocaleString("fr-FR")} F
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      <span className="flex items-center gap-1.5 text-stone-700">
                        <Clock className="size-3.5 text-stone-400" aria-hidden="true" />
                        {l.joursTravailles} jour(s) travaillé(s)
                      </span>
                      <span className="flex items-center gap-1.5 text-stone-700">
                        <Clock className="size-3.5 text-stone-400" aria-hidden="true" />
                        Sup : {minutesEnHeures(l.heuresSupMinutes)}
                      </span>
                      <span className="flex items-center gap-1.5 text-stone-700">
                        <Clock className="size-3.5 text-stone-400" aria-hidden="true" />
                        Retards : {minutesEnHeures(l.retardMinutes)}
                      </span>
                      <span className={cn("flex items-center gap-1.5", l.absences > 0 ? "font-semibold text-red-700" : "text-stone-700")}>
                        <UserRoundX className="size-3.5 text-stone-400" aria-hidden="true" />
                        {l.absences} absence(s) non autorisée(s)
                      </span>
                      {(l.joursAutorises ?? 0) > 0 ? (
                        <span className="flex items-center gap-1.5 font-semibold text-violet-700">
                          <CalendarClock className="size-3.5 text-violet-400" aria-hidden="true" />
                          {l.joursAutorises} jour(s) autorisé(s)
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone-100 pt-2 text-xs">
                      <span className="text-muted-foreground">
                        Base : <span className="font-bold text-stone-900">{l.montantBase.toLocaleString("fr-FR")} FCFA</span>
                      </span>
                      <span className="text-muted-foreground">
                        Sup : <span className="font-bold text-stone-900">{l.montantSup.toLocaleString("fr-FR")} FCFA</span>
                      </span>
                    </div>
                    {l.pdfUrl ? (
                      <a
                        href={l.pdfUrl}
                        download={`fiche-paie-${formatNomPropre(l.name).replace(/\s+/g, "-").toLowerCase()}-${periodeChargee ?? mois}.pdf`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        <FileText className="size-3.5" aria-hidden="true" />
                        Fiche de paie PDF
                      </a>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        {periodes.length > 0 && periodeChargee ? (
          <p className="text-center text-[11px] text-muted-foreground">
            Dernière période calculée : {formatDate(periodes.find((p) => p.mois === periodeChargee)?.createdAt ?? new Date().toISOString())}
          </p>
        ) : null}

        <Card className="py-3">
          <CardContent className="flex items-start gap-2 px-4">
            <Wallet className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">
              Règle de retenue : base = salaire − (salaire ÷ 26 × absences non autorisées). Heures sup payées au taux configuré par employé.
              Les jours autorisés (permission, congé, maladie, jour férié) sont exclus du calcul — aucune retenue. Les fiches individuelles sont jointes à chaque ligne.
            </p>
          </CardContent>
        </Card>
      </div>
  );
}
