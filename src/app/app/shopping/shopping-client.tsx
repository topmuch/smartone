"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MessageCircle, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type ShoppingItemRow = { id: string; name: string; quantity: number; done: boolean };

type Props = { logementName: string; residenceName: string; items: ShoppingItemRow[] };

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

export default function ShoppingClient({ logementName, residenceName, items }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [adding, setAdding] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const remaining = items.filter((i) => !i.done);

  async function addItem() {
    if (name.trim().length < 2) {
      toast.error("Indiquez l'article à acheter.");
      return;
    }
    setAdding(true);
    try {
      await callApi("/api/app/shopping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), quantity: Number.parseInt(quantity, 10) || 1 }),
      });
      setName("");
      setQuantity("1");
      toast.success("Article ajouté à la liste.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ajout impossible.");
    } finally {
      setAdding(false);
    }
  }

  async function toggleItem(item: ShoppingItemRow, done: boolean) {
    setTogglingId(item.id);
    try {
      await callApi("/api/app/shopping", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, done }),
      });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible.");
    } finally {
      setTogglingId(null);
    }
  }

  async function removeItem(item: ShoppingItemRow) {
    try {
      await callApi(`/api/app/shopping?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
      toast.success(`« ${item.name} » retiré de la liste.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible.");
    }
  }

  const orderMessage =
    `Bonjour, je souhaite commander pour ${logementName}, ${residenceName} :\n` +
    remaining.map((i) => `- ${i.name} x${i.quantity}`).join("\n") +
    "\nMerci de confirmer la livraison.";

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <ShoppingCart className="h-5 w-5 text-emerald-700" aria-hidden="true" />
              Liste de courses
            </h1>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
              {remaining.length} restant{remaining.length > 1 ? "s" : ""}
            </span>
          </div>
          <div className="grid grid-cols-[1fr_72px_auto] items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="shopping-name" className="sr-only">
                Article
              </Label>
              <Input
                id="shopping-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. Sac de riz 25 kg"
                onKeyDown={(e) => {
                  if (e.key === "Enter") addItem();
                }}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="shopping-qty" className="sr-only">
                Quantité
              </Label>
              <Input
                id="shopping-qty"
                type="number"
                min={1}
                max={99}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                aria-label="Quantité"
              />
            </div>
            <Button onClick={addItem} disabled={adding} className="min-h-[44px] gap-1.5">
              {adding && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Ajouter
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-2">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <ShoppingCart className="h-8 w-8 text-stone-400" aria-hidden="true" />
              <p className="text-sm font-semibold">Votre liste est vide</p>
              <p className="text-xs text-muted-foreground">
                Ajoutez ce qu&apos;il manque à la maison, puis envoyez la liste à la supérette.
              </p>
            </div>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 px-2 py-3">
                  <Checkbox
                    checked={item.done}
                    onCheckedChange={(checked) => toggleItem(item, checked === true)}
                    disabled={togglingId === item.id}
                    aria-label={`Marquer « ${item.name} » comme ${item.done ? "à acheter" : "acheté"}`}
                    className="h-5 w-5"
                  />
                  <span
                    className={`min-w-0 flex-1 text-sm ${item.done ? "text-muted-foreground line-through" : "font-medium"}`}
                  >
                    {item.name}
                    <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                      x{item.quantity}
                    </span>
                  </span>
                  {togglingId === item.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    onClick={() => removeItem(item)}
                    aria-label={`Supprimer ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Button asChild disabled={remaining.length === 0} className="min-h-[48px] gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(orderMessage)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            toast.success("Liste ouverte dans WhatsApp : envoyez le message à la supérette pour confirmer.")
          }
        >
          <MessageCircle className="h-5 w-5" aria-hidden="true" />
          Envoyer à la supérette ({remaining.length})
        </a>
      </Button>
      {remaining.length === 0 && items.length > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          Tout est acheté : cochez de nouveaux articles ou ajoutez-en pour commander.
        </p>
      )}
    </div>
  );
}
