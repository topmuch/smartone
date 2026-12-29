"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Clock, Loader2, Minus, Plus, Repeat, ShoppingCart, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BOUTIQUE_CATEGORY_LABELS, COMMANDE_STATUT_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

type ProduitDto = { id: string; name: string; description: string | null; price: number; unit: string; stock: number | null };
type BoutiqueDto = { id: string; name: string; category: string; phone: string | null; address: string | null; commissionRate: number; produits: ProduitDto[] };
type LigneDto = { name: string; price: number; qty: number };
type CommandeDto = {
  id: string;
  boutiqueName: string;
  statut: string;
  total: number;
  commission: number;
  deliveryNote: string | null;
  lignes: LigneDto[];
  createdAt: string;
  deliveredAt: string | null;
  qrUrl: string | null;
  deliveryQrToken: string;
};
type RecurrenteDto = { id: string; boutiqueName: string; items: LigneDto[]; heure: number; jours: string; nextRunAt: string | null };

const DAY_LABELS: Record<string, string> = { "1": "L", "2": "M", "3": "M", "4": "J", "5": "V", "6": "S", "7": "D" };

function fcfa(amount: number) {
  return `${amount.toLocaleString("fr-FR")} FCFA`;
}

export function MarketplaceClient() {
  const [data, setData] = useState<{ boutiques: BoutiqueDto[]; commandes: CommandeDto[]; recurrentes: RecurrenteDto[] } | null>(null);
  const [activeBoutique, setActiveBoutique] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [moyen, setMoyen] = useState<"WAVE" | "OM" | "CASH">("WAVE");
  const [note, setNote] = useState("");
  const [checkout, setCheckout] = useState<{ url: string | null; paymentId: string | null; commandeId: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [qrOpen, setQrOpen] = useState<CommandeDto | null>(null);
  const [recurrenceOpen, setRecurrenceOpen] = useState(false);
  const [recHeure, setRecHeure] = useState("7");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/app/marketplace", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const boutique = useMemo(() => data?.boutiques.find((b) => b.id === activeBoutique) ?? null, [data, activeBoutique]);

  const cartLines = useMemo(() => {
    if (!boutique) return [];
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([produitId, qty]) => {
        const p = boutique.produits.find((x) => x.id === produitId);
        if (!p) return null;
        return { produitId, name: p.name, price: p.price, qty, unit: p.unit };
      })
      .filter((l): l is { produitId: string; name: string; price: number; qty: number; unit: string } => l !== null);
  }, [cart, boutique]);

  const cartTotal = cartLines.reduce((s, l) => s + l.price * l.qty, 0);

  function addToCart(p: ProduitDto) {
    setCart((prev) => {
      const current = prev[p.id] ?? 0;
      if (p.stock != null && current + 1 > p.stock) {
        toast.error(`Stock maximum : ${p.stock}`);
        return prev;
      }
      return { ...prev, [p.id]: current + 1 };
    });
    if (!activeBoutique) setActiveBoutique(null);
  }

  function removeFromCart(p: { id: string }) {
    setCart((prev) => {
      const next = { ...prev };
      const current = next[p.id] ?? 0;
      if (current <= 1) delete next[p.id];
      else next[p.id] = current - 1;
      return next;
    });
  }

  async function submitOrder() {
    if (!boutique || cartLines.length === 0) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/app/marketplace/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boutiqueId: boutique.id, items: cartLines.map((l) => ({ produitId: l.produitId, qty: l.qty })), moyen, deliveryNote: note }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Commande impossible");
        return;
      }
      setCart({});
      setNote("");
      if (json.checkoutUrl) {
        setCheckout({ url: json.checkoutUrl, paymentId: json.paymentId, commandeId: json.commandeId });
      } else {
        toast.success(`Commande enregistrée : ${fcfa(json.total)} à payer à la livraison`);
      }
      await load();
    } finally {
      setSubmitting(false);
    }
  }

  async function payRecurrent(commande: CommandeDto, moyenLocal: "WAVE" | "OM" | "CASH") {
    setBusy(commande.id);
    try {
      const res = await fetch("/api/app/marketplace/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commande.id, action: "pay", moyen: moyenLocal }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Paiement impossible");
        return;
      }
      if (json.checkoutUrl) {
        setCheckout({ url: json.checkoutUrl, paymentId: json.paymentId, commandeId: commande.id });
      } else {
        toast.success("Commande payée en espèces à la livraison");
      }
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function confirmDelivery(commande: CommandeDto) {
    setBusy(commande.id);
    try {
      const res = await fetch("/api/app/marketplace/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commande.id, action: "delivered" }),
      });
      const json = await res.json();
      if (!res.ok) toast.error(json.error ?? "Impossible");
      else {
        toast.success("Livraison confirmée. Merci !");
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function cancelOrder(commande: CommandeDto) {
    setBusy(commande.id);
    try {
      const res = await fetch("/api/app/marketplace/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: commande.id, action: "cancel" }),
      });
      const json = await res.json();
      if (!res.ok) toast.error(json.error ?? "Impossible");
      else {
        toast.success("Commande annulée");
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function deleteRecurrente(id: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/app/marketplace/recurrentes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        toast.success("Commande récurrente supprimée");
        await load();
      }
    } finally {
      setBusy(null);
    }
  }

  async function createRecurrence() {
    if (!boutique || cartLines.length === 0) {
      toast.error("Ajoutez d'abord des articles au panier dans une boutique");
      return;
    }
    setBusy("rec");
    try {
      const res = await fetch("/api/app/marketplace/recurrentes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boutiqueId: boutique.id, items: cartLines.map((l) => ({ produitId: l.produitId, qty: l.qty })), heure: Number(recHeure), jours: [1, 2, 3, 4, 5, 6, 7] }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success("Commande récurrente créée — chaque matin à l'heure choisie, payez en 1 tap");
      setRecurrenceOpen(false);
      await load();
    } finally {
      setBusy(null);
    }
  }

  // Poll du paiement après retour opérateur
  useEffect(() => {
    if (!checkout?.paymentId) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/payments/status?ref=${checkout.paymentId}`, { cache: "no-store" });
      const json = await res.json();
      if (json.status === "PAID") {
        clearInterval(timer);
        toast.success("Paiement confirmé — le livreur arrive bientôt");
        setCheckout(null);
        await load();
      } else if (json.status === "FAILED") {
        clearInterval(timer);
        toast.error("Paiement échoué — réessayez ou payez en espèces");
        setCheckout(null);
        await load();
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [checkout, load]);

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-stone-900">Marketplace de la résidence</h1>
        <p className="text-sm text-stone-500">Boutiques partenaires — livraison à la villa, paiement Wave / OM / espèces</p>
      </div>

      {/* Boutiques */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {data.boutiques.map((b) => (
          <button
            key={b.id}
            onClick={() => setActiveBoutique(b.id)}
            className={cn(
              "flex items-center gap-3 rounded-xl border p-3 text-left transition-colors",
              activeBoutique === b.id ? "border-emerald-600 bg-emerald-50" : "border-stone-200 bg-white hover:border-emerald-300"
            )}
          >
            <Store className="h-8 w-8 shrink-0 text-emerald-700" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate font-medium text-stone-900">{b.name}</p>
              <p className="text-xs text-stone-500">
                {BOUTIQUE_CATEGORY_LABELS[b.category] ?? b.category} · {b.produits.length} produits
              </p>
            </div>
          </button>
        ))}
      </div>

      {/* Catalogue boutique sélectionnée */}
      {boutique && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{boutique.name}</CardTitle>
            <CardDescription>{boutique.address ?? "Livraison dans la résidence"}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {boutique.produits.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-100 p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-stone-500">
                    {fcfa(p.price)} / {p.unit}
                    {p.stock != null ? ` · stock ${p.stock}` : ""}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => addToCart(p)} className="shrink-0">
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Panier */}
      {cartLines.length > 0 && boutique && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingCart className="h-4 w-4" /> Panier — {boutique.name}
            </CardTitle>
            <Button variant="ghost" size="icon" onClick={() => setCart({})} aria-label="Vider le panier">
              <Trash2 className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {cartLines.map((l) => (
              <div key={l.produitId} className="flex items-center justify-between text-sm">
                <span className="min-w-0 truncate">
                  {l.name} <span className="text-stone-500">× {l.qty}</span>
                </span>
                <span className="flex items-center gap-2">
                  {fcfa(l.price * l.qty)}
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => removeFromCart({ id: l.produitId })} aria-label="Retirer un">
                    <Minus className="h-3 w-3" />
                  </Button>
                </span>
              </div>
            ))}
            <div className="flex justify-between border-t border-emerald-200 pt-2 font-semibold">
              <span>Total</span>
              <span>{fcfa(cartTotal)}</span>
            </div>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note pour le livreur (optionnel)"
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <Select value={moyen} onValueChange={(v) => setMoyen(v as typeof moyen)}>
                <SelectTrigger className="w-[190px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WAVE">Wave</SelectItem>
                  <SelectItem value="OM">Orange Money</SelectItem>
                  <SelectItem value="CASH">Espèces à la livraison</SelectItem>
                </SelectContent>
              </Select>
              <Button onClick={submitOrder} disabled={submitting} className="flex-1 bg-emerald-800 hover:bg-emerald-900">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : `Commander ${fcfa(cartTotal)}`}
              </Button>
              <Button variant="outline" onClick={() => setRecurrenceOpen(true)} aria-label="Rendre récurrent">
                <Repeat className="h-4 w-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Commandes récurrentes */}
      {data.recurrentes.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Repeat className="h-4 w-4" /> Commandes récurrentes
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {data.recurrentes.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50/60 p-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.items.map((i) => `${i.qty}× ${i.name}`).join(" + ")}</p>
                  <p className="text-xs text-stone-500">
                    {r.boutiqueName} · chaque jour à {String(r.heure).padStart(2, "0")}h ·{" "}
                    {r.nextRunAt ? `prochaine : ${formatDateTime(r.nextRunAt)}` : "programmée"}
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => deleteRecurrente(r.id)} disabled={busy === r.id} aria-label="Supprimer">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Mes commandes */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Mes commandes</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {data.commandes.length === 0 && <p className="text-sm text-stone-500">Aucune commande pour l'instant.</p>}
          {data.commandes.map((c) => (
            <div key={c.id} className="rounded-xl border border-stone-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{c.boutiqueName}</p>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    c.statut === "A_CONFIRMER" && "bg-amber-100 text-amber-800",
                    c.statut === "PAYEE" && "bg-sky-100 text-sky-800",
                    c.statut === "EN_PREPARATION" && "bg-stone-100 text-stone-700",
                    c.statut === "PRETE" && "bg-violet-100 text-violet-800",
                    c.statut === "EN_LIVRAISON" && "bg-indigo-100 text-indigo-800",
                    c.statut === "LIVREE" && "bg-emerald-100 text-emerald-800",
                    c.statut === "ANNULEE" && "bg-red-100 text-red-700"
                  )}
                >
                  {COMMANDE_STATUT_LABELS[c.statut] ?? c.statut}
                </span>
              </div>
              <p className="mt-1 text-sm text-stone-600">
                {c.lignes.map((l) => `${l.qty}× ${l.name}`).join(", ")} — <span className="font-medium">{fcfa(c.total)}</span>
                {c.commission > 0 && <span className="text-xs text-stone-400"> (dont commission résidence {fcfa(c.commission)})</span>}
              </p>
              <p className="text-xs text-stone-400">{formatDateTime(c.createdAt)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {c.statut === "A_CONFIRMER" && (
                  <>
                    <Button size="sm" onClick={() => payRecurrent(c, "WAVE")} disabled={busy === c.id} className="bg-emerald-800 hover:bg-emerald-900">
                      Payer Wave
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => payRecurrent(c, "OM")} disabled={busy === c.id}>
                      Orange Money
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => payRecurrent(c, "CASH")} disabled={busy === c.id}>
                      Espèces
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => cancelOrder(c)} disabled={busy === c.id} className="text-red-600">
                      Annuler
                    </Button>
                  </>
                )}
                {c.qrUrl && ["PAYEE", "EN_PREPARATION", "PRETE", "EN_LIVRAISON"].includes(c.statut) && (
                  <Button size="sm" variant="outline" onClick={() => setQrOpen(c)}>
                    QR livreur
                  </Button>
                )}
                {["EN_LIVRAISON", "PRETE", "PAYEE"].includes(c.statut) && (
                  <Button size="sm" variant="outline" onClick={() => confirmDelivery(c)} disabled={busy === c.id}>
                    <Clock className="h-3 w-3" /> Reçu
                  </Button>
                )}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Dialog paiement opérateur */}
      <Dialog open={Boolean(checkout)} onOpenChange={(open) => !open && setCheckout(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Paiement mobile sécurisé</DialogTitle>
            <DialogDescription>
              Confirmez le paiement chez l'opérateur dans la fenêtre qui s'ouvre. SmartOne vérifie le statut en temps réel.
            </DialogDescription>
          </DialogHeader>
          {checkout?.url ? (
            <div className="flex flex-col gap-3">
              <Button asChild className="bg-emerald-800 hover:bg-emerald-900">
                <a href={checkout.url} target="_blank" rel="noopener noreferrer">
                  Ouvrir la page de paiement
                </a>
              </Button>
              <p className="flex items-center justify-center gap-2 text-sm text-stone-500">
                <Loader2 className="h-4 w-4 animate-spin" /> En attente de confirmation de l'opérateur…
              </p>
            </div>
          ) : (
            <p className="text-sm text-stone-500">Session de paiement introuvable.</p>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog QR livreur */}
      <Dialog open={Boolean(qrOpen)} onOpenChange={(open) => !open && setQrOpen(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>QR livreur — {qrOpen?.boutiqueName}</DialogTitle>
            <DialogDescription>
              Montrez ce QR à la guérite : le gardien l'importe et le livreur arrive jusqu'à votre porte. Code : {qrOpen?.deliveryQrToken}
            </DialogDescription>
          </DialogHeader>
          {qrOpen?.qrUrl && (
            <div className="flex justify-center">
              <Image src={qrOpen.qrUrl} alt="QR livreur" width={260} height={260} unoptimized className="rounded-xl border" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog récurrence */}
      <Dialog open={recurrenceOpen} onOpenChange={setRecurrenceOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Commande récurrente</DialogTitle>
            <DialogDescription>
              Chaque jour à l'heure choisie, SmartOne crée votre commande avec ces articles : vous la payez en 1 tap (notification).
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <span className="text-sm">Tous les jours à</span>
            <Select value={recHeure} onValueChange={setRecHeure}>
              <SelectTrigger className="w-[100px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: 24 }, (_, h) => (
                  <SelectItem key={h} value={String(h)}>
                    {String(h).padStart(2, "0")}h00
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={createRecurrence} disabled={busy === "rec"} className="bg-emerald-800 hover:bg-emerald-900">
            {busy === "rec" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer la récurrence"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
