"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, PlusCircle, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { FACTURE_TYPE_LABELS, FACTURE_TYPES } from "@/lib/constants";
import { monthStr, addDaysStr, dateStr } from "@/lib/amenities";
import { cn } from "@/lib/utils";

type FactureRow = {
  id: string;
  logementId: string;
  logementName: string;
  type: string;
  mois: string;
  label: string | null;
  detail: string | null;
  montant: number;
  statut: string;
  dateEcheance: string;
  payments: { id: string; moyen: string; reference: string; montant: number; date: string }[];
};

type LogementOption = { id: string; name: string };

export function FacturesClient({ logements }: { logements: LogementOption[] }) {
  const [mois, setMois] = useState(monthStr());
  const [logementFilter, setLogementFilter] = useState(""); // "" = tous les logements
  const [allMonths, setAllMonths] = useState(false); // historique complet par logement
  const [stats, setStats] = useState({ totalDue: 0, totalPaid: 0, totalUnpaid: 0, lateCount: 0, paidCount: 0, totalCount: 0 });
  const [factures, setFactures] = useState<FactureRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [importType, setImportType] = useState("CHARGES");
  const [importMois, setImportMois] = useState(monthStr());
  const [importEcheance, setImportEcheance] = useState(addDaysStr(dateStr(), 10));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (allMonths && logementFilter) {
      params.set("scope", "logement");
      params.set("logementId", logementFilter);
    } else {
      params.set("mois", mois);
      if (logementFilter) params.set("logementId", logementFilter);
    }
    const res = await fetch(`/api/manager/factures?${params.toString()}`);
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      toast.error(data.error ?? "Erreur de chargement");
      return;
    }
    setStats(data.stats);
    setFactures(data.factures);
  }, [mois, logementFilter, allMonths]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveImport() {
    const parsed: Record<string, number> = {};
    for (const [id, v] of Object.entries(amounts)) {
      const n = Number(v);
      if (n > 0) parsed[id] = n;
    }
    if (Object.keys(parsed).length === 0) {
      toast.error("Saisissez au moins un montant.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/manager/factures", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mois: importMois, type: importType, dateEcheance: importEcheance, amounts: parsed }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Enregistrement impossible");
      return;
    }
    toast.success(`${data.created} facture${data.created > 1 ? "s" : ""} enregistrée${data.created > 1 ? "s" : ""} — ${data.notified} notification${data.notified > 1 ? "s" : ""} envoyée${data.notified > 1 ? "s" : ""} aux résidents.`);
    setImportOpen(false);
    setAmounts({});
    await load();
  }

  async function markPaid(id: string) {
    const res = await fetch("/api/manager/factures", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "markPaid" }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    toast.success("Encaissement enregistré.");
    await load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/manager/factures?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Suppression impossible");
      return;
    }
    toast.success("Facture supprimée.");
    await load();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Charges, compteurs et paiements</h1>
          <p className="mt-1 text-sm text-muted-foreground">Facturez chaque logement — les résidents paient par Wave ou Orange Money.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={logementFilter || "all"} onValueChange={(v) => setLogementFilter(v === "all" ? "" : v)}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les logements</SelectItem>
              {logements.map((l) => (
                <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {logementFilter && (
            <div className="flex items-center gap-1.5 rounded-lg border px-3 py-2">
              <input
                id="all-months"
                type="checkbox"
                className="h-3.5 w-3.5 accent-emerald-600"
                checked={allMonths}
                onChange={(e) => setAllMonths(e.target.checked)}
              />
              <label htmlFor="all-months" className="text-xs font-medium text-muted-foreground">
                Historique complet
              </label>
            </div>
          )}
          <Select value={mois} onValueChange={(v) => setMois(v)} disabled={allMonths}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }, (_, i) => {
                const d = new Date();
                d.setUTCDate(1);
                d.setUTCMonth(d.getUTCMonth() - i);
                const m = d.toISOString().slice(0, 7);
                return <SelectItem key={m} value={m}>{m}</SelectItem>;
              })}
            </SelectContent>
          </Select>
          <Dialog open={importOpen} onOpenChange={setImportOpen}>
            <DialogTrigger asChild>
              <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
                <Upload className="mr-1.5 h-4 w-4" /> Saisir / importer
              </Button>
            </DialogTrigger>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Factures du mois</DialogTitle>
                <DialogDescription>Saisissez un montant par logement — les factures existantes impayées sont mises à jour.</DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Type</Label>
                    <Select value={importType} onValueChange={setImportType}>
                      <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.values(FACTURE_TYPES).map((t) => (
                          <SelectItem key={t} value={t}>{FACTURE_TYPE_LABELS[t]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="imp-mois">Mois</Label>
                    <Input id="imp-mois" type="month" value={importMois} onChange={(e) => setImportMois(e.target.value)} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="imp-ech">Échéance</Label>
                  <Input id="imp-ech" type="date" value={importEcheance} onChange={(e) => setImportEcheance(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Montants par logement (FCFA)</Label>
                  <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border p-3">
                    {logements.map((l) => (
                      <div key={l.id} className="flex items-center gap-2">
                        <span className="flex-1 truncate text-sm">{l.name}</span>
                        <Input
                          type="number"
                          min="0"
                          placeholder="0"
                          className="w-32"
                          value={amounts[l.id] ?? ""}
                          onChange={(e) => setAmounts({ ...amounts, [l.id]: e.target.value })}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setImportOpen(false)}>Annuler</Button>
                <Button onClick={saveImport} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
                  <PlusCircle className="mr-1.5 h-4 w-4" /> Enregistrer et notifier
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Tableau de bord */}
      <section className="grid gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-muted-foreground">Total dû</p>
          <p className="mt-1 text-2xl font-bold">{stats.totalDue.toLocaleString("fr-FR")} FCFA</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-muted-foreground">Encaissé</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{stats.totalPaid.toLocaleString("fr-FR")} FCFA</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-muted-foreground">Impayé</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{stats.totalUnpaid.toLocaleString("fr-FR")} FCFA</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium uppercase text-muted-foreground">En retard</p>
          <p className={cn("mt-1 text-2xl font-bold", stats.lateCount > 0 ? "text-red-600" : "text-stone-500")}>
            {stats.lateCount} logement{stats.lateCount > 1 ? "s" : ""}
          </p>
        </Card>
      </section>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && factures.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          Aucune facture pour {mois}. Utilisez « Saisir / importer » pour créer les factures du mois.
        </Card>
      )}

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th className="p-3 font-semibold">Logement</th>
              <th className="p-3 font-semibold">Type</th>
              <th className="p-3 font-semibold">Montant</th>
              <th className="p-3 font-semibold">Échéance</th>
              <th className="p-3 font-semibold">Statut</th>
              <th className="p-3 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {factures.map((f) => (
              <tr key={f.id} className="border-b last:border-0">
                <td className="p-3 font-medium">{f.logementName}</td>
                <td className="p-3">{FACTURE_TYPE_LABELS[f.type] ?? f.type}</td>
                <td className="p-3 font-semibold">{f.montant.toLocaleString("fr-FR")} FCFA</td>
                <td className="p-3">{f.dateEcheance}</td>
                <td className="p-3">
                  {f.statut === "PAID" ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                      Payée · {f.payments[0]?.moyen === "CASH" ? "espèces" : f.payments[0]?.moyen === "WAVE" ? "Wave" : "OM"}
                    </span>
                  ) : f.dateEcheance < dateStr() ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">En retard</span>
                  ) : (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">À payer</span>
                  )}
                </td>
                <td className="p-3">
                  <div className="flex gap-1.5">
                    {f.statut === "UNPAID" && (
                      <Button size="sm" variant="outline" className="text-emerald-700 hover:bg-emerald-50" onClick={() => markPaid(f.id)}>
                        <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Espèces
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => window.open(`/api/app/factures/${f.id}/pdf`, "_blank")}>
                      <Download className="mr-1 h-3.5 w-3.5" /> PDF
                    </Button>
                    {f.statut === "UNPAID" && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50">
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Supprimer cette facture ?</AlertDialogTitle>
                            <AlertDialogDescription>{f.logementName} — {FACTURE_TYPE_LABELS[f.type]} {f.mois}.</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(f.id)}>Supprimer</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
