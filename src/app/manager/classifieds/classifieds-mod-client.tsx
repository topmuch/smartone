"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CLASSIFIED_CATEGORY_LABELS } from "@/lib/constants";
import { cn, timeAgo } from "@/lib/utils";

type ItemDto = {
  id: string;
  categorie: string;
  titre: string;
  description: string;
  prix: number | null;
  photos: string[];
  statut: string;
  createdAt: string;
  expiresAt: string;
  authorName: string;
  logementName: string;
  reports: number;
};

export function ClassifiedsModClient({ items: initial }: { items: ItemDto[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);

  async function remove(id: string) {
    const res = await fetch(`/api/app/classifieds/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Suppression impossible");
      return;
    }
    toast.success("Annonce supprimée (modération syndic).");
    setItems((prev) => prev.filter((i) => i.id !== id));
    router.refresh();
  }

  const reported = items.filter((i) => i.reports > 0);
  const others = items.filter((i) => i.reports === 0);

  function Row({ item }: { item: ItemDto }) {
    return (
      <Card className={cn(item.reports > 0 && "border-red-300 bg-red-50/40")}>
        <CardContent className="flex items-start gap-3 p-4">
          {item.photos[0] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.photos[0]} alt="" className="h-16 w-16 rounded-lg border object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              {item.titre}
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
                {CLASSIFIED_CATEGORY_LABELS[item.categorie]}
              </span>
              {item.reports > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                  <ShieldAlert className="h-3 w-3" /> {item.reports} signalement{item.reports > 1 ? "s" : ""}
                </span>
              )}
              {item.statut !== "ACTIVE" && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] text-stone-600">{item.statut}</span>}
            </p>
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {item.authorName} · {item.logementName} · {timeAgo(item.createdAt)}
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="outline" className="shrink-0 text-red-600 hover:bg-red-50">
                <Trash2 className="mr-1 h-3.5 w-3.5" /> Supprimer
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Supprimer « {item.titre} » ?</AlertDialogTitle>
                <AlertDialogDescription>Suppression immédiate en un clic — l&apos;auteur ne sera pas notifié.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(item.id)}>Supprimer</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Modération des annonces</h1>
        <p className="mt-1 text-sm text-muted-foreground">Les annonces signalées par les résidents apparaissent en rouge.</p>
      </div>

      {reported.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-red-700">Signalées ({reported.length})</h2>
          {reported.map((i) => <Row key={i.id} item={i} />)}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">Toutes les annonces</h2>
        {others.length === 0 && reported.length === 0 && (
          <Card className="p-10 text-center text-sm text-muted-foreground">Aucune annonce dans la résidence.</Card>
        )}
        {others.map((i) => <Row key={i.id} item={i} />)}
      </section>
    </div>
  );
}
