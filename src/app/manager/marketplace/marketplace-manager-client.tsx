"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Store, ToggleLeft, ToggleRight, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BOUTIQUE_CATEGORY_LABELS, COMMANDE_STATUT_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

type ProduitDto = { id: string; name: string; description: string | null; price: number; unit: string; stock: number | null; active: boolean };
type BoutiqueDto = {
  id: string;
  name: string;
  category: string;
  phone: string | null;
  address: string | null;
  commissionRate: number;
  active: boolean;
  produits: ProduitDto[];
};
type CommandeDto = {
  id: string;
  boutiqueName: string;
  logementName: string;
  userName: string;
  statut: string;
  total: number;
  commission: number;
  lignes: { name: string; price: number; qty: number }[];
  deliveryQrToken: string;
  createdAt: string;
};

function fcfa(amount: number) {
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

export function MarketplaceManagerClient() {
  const [data, setData] = useState<{ boutiques: BoutiqueDto[]; commandes: CommandeDto[]; stats: { caTotal: number; commissionsTotal: number; commandesLivrees: number } } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [boutiqueOpen, setBoutiqueOpen] = useState(false);
  const [produitOpen, setProduitOpen] = useState<BoutiqueDto | null>(null);

  // Form boutique
  const [bName, setBName] = useState("");
  const [bCategory, setBCategory] = useState("SUPERETTE");
  const [bPhone, setBPhone] = useState("");
  const [bAddress, setBAddress] = useState("");
  const [bCommission, setBCommission] = useState("7");

  // Form produit
  const [pName, setPName] = useState("");
  const [pPrice, setPPrice] = useState("");
  const [pUnit, setPUnit] = useState("unité");
  const [pStock, setPStock] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/manager/marketplace", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function post(body: Record<string, unknown>, successMsg: string) {
    const res = await fetch("/api/manager/marketplace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? "Impossible");
      return false;
    }
    toast.success(successMsg);
    await load();
    return true;
  }

  async function createBoutique() {
    setBusy("boutique");
    const ok = await post(
      {
        action: "boutique",
        name: bName,
        category: bCategory,
        phone: bPhone,
        address: bAddress,
        commissionRate: Number(bCommission) / 100,
      },
      "Boutique partenaire créée"
    );
    if (ok) {
      setBoutiqueOpen(false);
      setBName("");
      setBPhone("");
      setBAddress("");
    }
    setBusy(null);
  }

  async function createProduit() {
    if (!produitOpen) return;
    setBusy("produit");
    const ok = await post(
      {
        action: "produit",
        boutiqueId: produitOpen.id,
        name: pName,
        price: Number(pPrice),
        unit: pUnit,
        stock: pStock === "" ? null : Number(pStock),
      },
      "Produit ajouté au catalogue"
    );
    if (ok) {
      setProduitOpen(null);
      setPName("");
      setPPrice("");
      setPStock("");
    }
    setBusy(null);
  }

  async function setCommandeStatut(commande: CommandeDto, statut: string) {
    setBusy(commande.id);
    await post({ action: "commande-statut", commandeId: commande.id, statut }, `Commande : ${COMMANDE_STATUT_LABELS[statut] ?? statut}`);
    setBusy(null);
  }

  async function toggleBoutique(b: BoutiqueDto) {
    setBusy(b.id);
    const res = await fetch("/api/manager/marketplace", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "boutique-toggle", boutiqueId: b.id, active: !b.active }),
    });
    const json = await res.json();
    if (!res.ok) toast.error(json.error ?? "Impossible");
    else toast.success(b.active ? "Boutique fermée" : "Boutique réactivée");
    await load();
    setBusy(null);
  }

  async function deleteProduit(p: ProduitDto, boutiqueId: string) {
    setBusy(p.id);
    const res = await fetch("/api/manager/marketplace", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "produit", produitId: p.id, boutiqueId }),
    });
    const json = await res.json();
    if (!res.ok) toast.error(json.error ?? "Impossible");
    else toast.success("Produit supprimé");
    await load();
    setBusy(null);
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Marketplace</h1>
          <p className="text-sm text-muted-foreground">Boutiques partenaires, commandes et commission City Connectée (5-10 %)</p>
        </div>
        <Button onClick={() => setBoutiqueOpen(true)} className="bg-emerald-600 hover:bg-emerald-700">
          <Plus className="mr-1.5 h-4 w-4" /> Nouvelle boutique
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Commissions encaissées</p>
            <p className="text-2xl font-bold">{fcfa(data.stats.commissionsTotal)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Chiffre d'affaires livré</p>
            <p className="text-2xl font-bold">{fcfa(data.stats.caTotal)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Commandes livrées</p>
            <p className="text-2xl font-bold">{data.stats.commandesLivrees}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Boutiques partenaires</CardTitle>
          <CardDescription>Le commerçant voit chaque commande payée, prépare, puis le livreur est scanné à l'entrée</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {data.boutiques.length === 0 && <p className="text-sm text-muted-foreground">Aucune boutique. Créez les partenaires de la zone (supérette, boulangerie, boucher…).</p>}
          {data.boutiques.map((b) => (
            <div key={b.id} className={cn("rounded-xl border p-3", b.active ? "border-stone-200" : "border-stone-200 bg-stone-50 opacity-70")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-semibold">
                    <Store className="h-4 w-4 text-emerald-600" /> {b.name}
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">{BOUTIQUE_CATEGORY_LABELS[b.category] ?? b.category}</span>
                    <span className="text-xs text-stone-400">commission {Math.round(b.commissionRate * 100)} %</span>
                    {!b.active && <span className="text-xs font-medium text-red-600">fermée</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{b.address ?? ""} {b.phone ? `· ${b.phone}` : ""} · {b.produits.length} produit(s)</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setProduitOpen(b)}>
                    <Plus className="h-3 w-3" /> Produit
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => toggleBoutique(b)} disabled={busy === b.id}>
                    {b.active ? <ToggleRight className="h-4 w-4" /> : <ToggleLeft className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              {b.produits.length > 0 && (
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {b.produits.map((p) => (
                    <div key={p.id} className="flex items-center justify-between rounded-lg border border-stone-100 px-2.5 py-1.5 text-sm">
                      <span className="min-w-0 truncate">
                        {p.name} <span className="text-xs text-stone-500">· {fcfa(p.price)}/{p.unit}{p.stock != null ? ` · stock ${p.stock}` : ""}{!p.active ? " · inactif" : ""}</span>
                      </span>
                      <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => deleteProduit(p, b.id)} disabled={busy === p.id} aria-label="Supprimer le produit">
                        <Trash2 className="h-3 w-3 text-red-500" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Commandes récentes</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {data.commandes.length === 0 && <p className="text-sm text-muted-foreground">Aucune commande pour l'instant.</p>}
          {data.commandes.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-100 p-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {c.boutiqueName} → {c.logementName}{" "}
                  <span className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    c.statut === "A_CONFIRMER" && "bg-amber-100 text-amber-800",
                    c.statut === "PAYEE" && "bg-sky-100 text-sky-800",
                    c.statut === "EN_PREPARATION" && "bg-stone-100 text-stone-700",
                    c.statut === "PRETE" && "bg-violet-100 text-violet-800",
                    c.statut === "EN_LIVRAISON" && "bg-indigo-100 text-indigo-800",
                    c.statut === "LIVREE" && "bg-emerald-100 text-emerald-800",
                    c.statut === "ANNULEE" && "bg-red-100 text-red-700"
                  )}>
                    {COMMANDE_STATUT_LABELS[c.statut] ?? c.statut}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {c.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ")} · {fcfa(c.total)} · commission {fcfa(c.commission)} · QR {c.deliveryQrToken} · {formatDateTime(c.createdAt)}
                </p>
              </div>
              {["PAYEE", "EN_PREPARATION", "PRETE"].includes(c.statut) && (
                <div className="flex gap-2">
                  {c.statut === "PAYEE" && (
                    <Button size="sm" variant="outline" onClick={() => setCommandeStatut(c, "EN_PREPARATION")} disabled={busy === c.id}>
                      En préparation
                    </Button>
                  )}
                  {["PAYEE", "EN_PREPARATION"].includes(c.statut) && (
                    <Button size="sm" onClick={() => setCommandeStatut(c, "PRETE")} disabled={busy === c.id} className="bg-emerald-600 hover:bg-emerald-700">
                      Prête
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={boutiqueOpen} onOpenChange={setBoutiqueOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nouvelle boutique partenaire</DialogTitle>
            <DialogDescription>Supérette, boulangerie, boucher, poissonnier, pharmacie… Commission 5 à 10 %.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Nom (ex : Supérette Almadies Center)" />
            <Select value={bCategory} onValueChange={setBCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(BOUTIQUE_CATEGORY_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input value={bPhone} onChange={(e) => setBPhone(e.target.value)} placeholder="Téléphone" />
            <Input value={bAddress} onChange={(e) => setBAddress(e.target.value)} placeholder="Adresse" />
            <div className="flex items-center gap-2">
              <Input value={bCommission} onChange={(e) => setBCommission(e.target.value.replace(/[^0-9]/g, ""))} className="w-24" placeholder="7" />
              <span className="text-sm text-muted-foreground">% de commission (5 à 10)</span>
            </div>
            <Button onClick={createBoutique} disabled={busy === "boutique" || !bName.trim()} className="bg-emerald-600 hover:bg-emerald-700">
              {busy === "boutique" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer la boutique"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(produitOpen)} onOpenChange={(open) => !open && setProduitOpen(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ajouter un produit — {produitOpen?.name}</DialogTitle>
            <DialogDescription>Catalogue réel, prix en FCFA.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Nom du produit" />
            <div className="flex gap-2">
              <Input value={pPrice} onChange={(e) => setPPrice(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Prix FCFA" className="w-36" />
              <Input value={pUnit} onChange={(e) => setPUnit(e.target.value)} placeholder="Unité (kg, pièce…)" className="flex-1" />
              <Input value={pStock} onChange={(e) => setPStock(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Stock (∞)" className="w-24" />
            </div>
            <Button onClick={createProduit} disabled={busy === "produit" || !pName.trim() || !pPrice} className="bg-emerald-600 hover:bg-emerald-700">
              {busy === "produit" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ajouter au catalogue"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
