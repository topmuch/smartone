"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Building2, Download, FileText, Flame, Wallet, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { cn, formatDate } from "@/lib/utils";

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

const TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  CHARGES: Building2,
  EAU: Flame,
  ELECTRICITE: Zap,
};

export function InvoicesClient() {
  const [factures, setFactures] = useState<FactureDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<FactureDto | null>(null);
  const [busy, setBusy] = useState(false);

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
    toast.success(`Paiement confirmé — référence ${data.reference}. Le reçu est joint à la facture PDF.`);
    setPaying(null);
    await load();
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
              <span className={cn(
                "flex h-11 w-11 items-center justify-center rounded-xl",
                f.statut === "PAID" ? "bg-emerald-100 text-emerald-700" : isLate ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
              )}>
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {FACTURE_TYPE_LABELS[f.type] ?? f.type} · {f.mois}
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
                    Payé via {f.payment.moyen === "WAVE" ? "Wave" : f.payment.moyen === "OM" ? "Orange Money" : "espèces"} — réf {f.payment.reference}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <p className="text-lg font-bold">{f.montant.toLocaleString("fr-FR")} FCFA</p>
                <div className="flex gap-1.5">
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

      {/* Paiement */}
      <Dialog open={paying !== null} onOpenChange={(open) => !open && setPaying(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Payer {paying?.montant.toLocaleString("fr-FR")} FCFA</DialogTitle>
            <DialogDescription>
              {paying && `${FACTURE_TYPE_LABELS[paying.type]} — ${paying.logementName}, ${paying.mois}`}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            Mode démo : le paiement mobile est simulé. Branchez vos comptes marchands Wave / Orange Money pour les encaissements réels.
          </p>
          <div className="grid gap-3">
            <Button className="h-14 bg-[#1ce4c3] text-[#03211c] hover:bg-[#17c9ae]" disabled={busy} onClick={() => pay("WAVE")}>
              <Wallet className="mr-2 h-5 w-5" /> Payer avec Wave
            </Button>
            <Button className="h-14 bg-[#ff7900] text-white hover:bg-[#e66d00]" disabled={busy} onClick={() => pay("OM")}>
              <Wallet className="mr-2 h-5 w-5" /> Payer avec Orange Money
            </Button>
          </div>
          {busy && <p className="text-center text-sm text-muted-foreground">Traitement du paiement…</p>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
