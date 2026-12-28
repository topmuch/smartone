"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Building2, Download, FileText, Flame, Wallet, Zap, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { cn, formatDate, formatDateTime } from "@/lib/utils";

type FactureDto = {
  id: string;
  logementName: string;
  type: string;
  mois: string;
  label: string | null;
  detail: string | null;
  montant: number;
  statut: string;
  dateEcheance: string;
  payment: { moyen: string; reference: string; date: string } | null;
};

type FactureDetailDto = FactureDto & {
  payments: { moyen: string; reference: string; montant: number; status: string; date: string }[];
};

const TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  CHARGES: Building2,
  EAU: Flame,
  ELECTRICITE: Zap,
};

const MOYEN_LABELS: Record<string, string> = {
  WAVE: "Wave",
  OM: "Orange Money",
  CASH: "Espèces",
};

export function InvoicesClient() {
  const searchParams = useSearchParams();
  const [factures, setFactures] = useState<FactureDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<FactureDto | null>(null);
  const [detail, setDetail] = useState<FactureDetailDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [pollRef, setPollRef] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/app/factures");
    const data = await res.json();
    setLoading(false);
    if (res.ok) setFactures(data.factures);
    else toast.error(data.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Retour depuis l'opérateur : /app/invoices?payment=PAID|FAILED|PENDING&ref=<paymentId>
  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    const ref = searchParams.get("ref");
    if (!paymentStatus && !ref) return;
    if (paymentStatus === "PAID") {
      toast.success("Paiement confirmé par l'opérateur. Le reçu est joint à la facture PDF.");
    } else if (paymentStatus === "FAILED") {
      toast.error("Paiement non abouti — vous pouvez réessayer depuis Mes factures.");
    } else if (ref) {
      setPollRef(ref);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Polling du statut réel auprès de l'opérateur tant que le paiement est en attente
  useEffect(() => {
    if (!pollRef) return;
    let alive = true;
    let attempts = 0;
    const tick = async () => {
      attempts += 1;
      try {
        const res = await fetch(`/api/payments/status?ref=${pollRef}`, { cache: "no-store" });
        const data = await res.json();
        if (!alive) return;
        if (data.status === "PAID") {
          setPollRef(null);
          toast.success("Paiement confirmé par l'opérateur.");
          await load();
          return;
        }
        if (data.status === "FAILED" || attempts >= 20) {
          setPollRef(null);
          if (data.status === "FAILED") toast.error("Paiement refusé ou annulé par l'opérateur.");
          return;
        }
      } catch {
        // on retente au prochain cycle
      }
    };
    void tick();
    const timer = setInterval(tick, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [pollRef, load]);

  async function pay(moyen: "WAVE" | "OM") {
    if (!paying) return;
    setBusy(true);
    const res = await fetch(`/api/app/factures/${paying.id}/pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moyen }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Paiement impossible");
      return;
    }
    // Redirection vers la page de paiement réelle de l'opérateur (Wave / Orange Money)
    setPaying(null);
    window.location.href = data.checkoutUrl;
  }

  async function openDetail(f: FactureDto) {
    const res = await fetch(`/api/app/factures/${f.id}`);
    const data = await res.json();
    if (res.ok) setDetail(data.facture);
    else toast.error(data.error ?? "Détail indisponible");
  }

  const unpaid = factures.filter((f) => f.statut === "UNPAID");
  const paid = factures.filter((f) => f.statut === "PAID");
  const totalUnpaid = unpaid.reduce((a, f) => a + f.montant, 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Mes factures</h1>
        <p className="mt-1 text-sm text-muted-foreground">Charges, eau et électricité — payables par Wave ou Orange Money.</p>
      </div>

      {pollRef && (
        <Card className="border-blue-300 bg-blue-50 p-4">
          <p className="text-sm font-semibold text-blue-900">Vérification du paiement auprès de l&apos;opérateur…</p>
        </Card>
      )}

      {totalUnpaid > 0 && (
        <Card className="border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            {unpaid.length} facture{unpaid.length > 1 ? "s" : ""} à payer — total {totalUnpaid.toLocaleString("fr-FR")} FCFA
          </p>
        </Card>
      )}

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && factures.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          Aucune facture. Votre syndic publie ici les charges, l&apos;eau et l&apos;électricité de votre logement.
        </Card>
      )}

      {[...unpaid, ...paid].map((f) => {
        const Icon = TYPE_ICONS[f.type] ?? FileText;
        const isLate = f.statut === "UNPAID" && f.dateEcheance < new Date().toISOString().slice(0, 10);
        return (
          <Card key={f.id} className={cn(isLate && "border-red-300 bg-red-50/40")}>
            <CardContent className="flex items-center gap-3 p-4">
              <button
                type="button"
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer",
                  f.statut === "PAID" ? "bg-emerald-100 text-emerald-700" : isLate ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
                )}
                aria-label={`Détail de la facture ${f.type} ${f.mois}`}
                onClick={() => openDetail(f)}
              >
                <Icon className="h-5 w-5" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 text-left hover:underline"
                    onClick={() => openDetail(f)}
                  >
                    {FACTURE_TYPE_LABELS[f.type] ?? f.type} · {f.mois}
                    <Eye className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  </button>
                  {f.statut === "PAID" ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Payée</span>
                  ) : isLate ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">En retard</span>
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">À payer</span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {f.logementName} · échéance {formatDate(f.dateEcheance)}
                  {f.detail ? ` · ${f.detail}` : ""}
                </p>
                {f.payment && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Payé via {MOYEN_LABELS[f.payment.moyen] ?? f.payment.moyen} — réf {f.payment.reference}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <p className="text-lg font-bold">{f.montant.toLocaleString("fr-FR")} FCFA</p>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => openDetail(f)}>
                    <Eye className="mr-1 h-3.5 w-3.5" /> Détail
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => window.open(`/api/app/factures/${f.id}/pdf`, "_blank")}>
                    <Download className="mr-1 h-3.5 w-3.5" /> PDF
                  </Button>
                  {f.statut === "UNPAID" && (
                    <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setPaying(f)}>
                      <Wallet className="mr-1 h-3.5 w-3.5" /> Payer
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* Détail facture */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {detail ? `${FACTURE_TYPE_LABELS[detail.type] ?? detail.type} · ${detail.mois}` : "Détail facture"}
            </DialogTitle>
            <DialogDescription>
              {detail && `${detail.logementName} — échéance ${formatDate(detail.dateEcheance)}`}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="rounded-xl border p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Montant</span>
                  <b>{detail.montant.toLocaleString("fr-FR")} FCFA</b>
                </div>
                <div className="mt-1 flex justify-between">
                  <span className="text-muted-foreground">Statut</span>
                  <span className={detail.statut === "PAID" ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>
                    {detail.statut === "PAID" ? "Payée" : "À payer"}
                  </span>
                </div>
                {detail.label && (
                  <div className="mt-1 flex justify-between gap-4">
                    <span className="text-muted-foreground">Libellé</span>
                    <span className="text-right">{detail.label}</span>
                  </div>
                )}
                {detail.detail && (
                  <div className="mt-1 flex justify-between gap-4">
                    <span className="shrink-0 text-muted-foreground">Détail / compteurs</span>
                    <span className="text-right">{detail.detail}</span>
                  </div>
                )}
              </div>
              <div>
                <p className="mb-1.5 text-sm font-semibold">Historique des paiements</p>
                {detail.payments.length === 0 && (
                  <p className="rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
                    Aucun paiement enregistré pour cette facture.
                  </p>
                )}
                <div className="space-y-1.5">
                  {detail.payments.map((p) => (
                    <div key={`${p.reference}-${p.date}`} className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold">{MOYEN_LABELS[p.moyen] ?? p.moyen} · {p.montant.toLocaleString("fr-FR")} FCFA</p>
                        <p className="text-muted-foreground">réf {p.reference} · {formatDateTime(p.date)}</p>
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          p.status === "PAID" ? "bg-emerald-100 text-emerald-800" : p.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
                        )}
                      >
                        {p.status === "PAID" ? "Confirmé" : p.status === "FAILED" ? "Échoué" : "En attente"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <Button variant="outline" className="w-full" onClick={() => window.open(`/api/app/factures/${detail.id}/pdf`, "_blank")}>
                <Download className="mr-1.5 h-4 w-4" /> Télécharger le PDF {detail.statut === "PAID" ? "avec reçu" : ""}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Paiement */}
      <Dialog open={paying !== null} onOpenChange={(open) => !open && setPaying(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Payer {paying?.montant.toLocaleString("fr-FR")} FCFA</DialogTitle>
            <DialogDescription>
              {paying && `${FACTURE_TYPE_LABELS[paying.type]} — ${paying.logementName}, ${paying.mois}`}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
            Vous allez être redirigé vers la page de paiement sécurisée de l&apos;opérateur. Le reçu est généré automatiquement après confirmation.
          </p>
          <div className="grid gap-3">
            <Button className="h-14 bg-[#1ce4c3] text-[#03211c] hover:bg-[#17c9ae]" disabled={busy} onClick={() => pay("WAVE")}>
              <Wallet className="mr-2 h-5 w-5" /> Payer avec Wave
            </Button>
            <Button className="h-14 bg-[#ff7900] text-white hover:bg-[#e66d00]" disabled={busy} onClick={() => pay("OM")}>
              <Wallet className="mr-2 h-5 w-5" /> Payer avec Orange Money
            </Button>
          </div>
          {busy && <p className="text-center text-sm text-muted-foreground">Ouverture de la session de paiement…</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
