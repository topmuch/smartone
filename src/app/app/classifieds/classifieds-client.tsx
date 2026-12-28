"use client";

import { useCallback, useEffect, useState } from "react";
import {
  HandHeart,
  ImagePlus,
  MessageCircle,
  Package,
  Plus,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  UserRoundSearch,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CLASSIFIED_CATEGORY_LABELS, CLASSIFIED_CATEGORIES } from "@/lib/constants";
import { cn, timeAgo } from "@/lib/utils";

type ClassifiedDto = {
  id: string;
  categorie: string;
  titre: string;
  description: string;
  prix: number | null;
  photos: string[];
  statut: string;
  createdAt: string;
  expiresAt: string;
  renewedCount?: number;
  authorName: string;
  logementName: string;
  mine: boolean;
};

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  VENTE: Tag,
  DON: HandHeart,
  RECHERCHE: UserRoundSearch,
  SERVICE: Wrench,
  NOUNOU: Package,
};

/** Compresse une image côté navigateur (max 800px, JPEG 70%). */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 800 / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function ClassifiedsClient() {
  const [items, setItems] = useState<ClassifiedDto[]>([]);
  const [filter, setFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<ClassifiedDto | null>(null);
  const [form, setForm] = useState({ categorie: "VENTE", titre: "", description: "", prix: "" });
  const [photos, setPhotos] = useState<string[]>([]);
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/app/classifieds");
    const data = await res.json();
    setLoading(false);
    if (res.ok) setItems(data.classifieds);
    else toast.error(data.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    const room = 3 - photos.length;
    for (const file of files.slice(0, room)) {
      try {
        const dataUrl = await compressImage(file);
        setPhotos((p) => (p.length < 3 ? [...p, dataUrl] : p));
      } catch {
        toast.error("Impossible de lire cette image.");
      }
    }
  }

  async function publish() {
    if (!form.titre.trim() || !form.description.trim()) {
      toast.error("Le titre et la description sont requis.");
      return;
    }
    setPublishing(true);
    const res = await fetch("/api/app/classifieds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categorie: form.categorie,
        titre: form.titre.trim(),
        description: form.description.trim(),
        prix: form.prix ? Number(form.prix) : null,
        photos,
      }),
    });
    const data = await res.json();
    setPublishing(false);
    if (!res.ok) {
      toast.error(data.error ?? "Publication impossible");
      return;
    }
    toast.success("Annonce publiée — visible par les résidents de votre résidence pendant 14 jours.");
    setCreateOpen(false);
    setForm({ categorie: "VENTE", titre: "", description: "", prix: "" });
    setPhotos([]);
    await load();
  }

  async function contactWhatsApp(id: string) {
    const res = await fetch(`/api/app/classifieds/${id}/contact`);
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Contact indisponible");
      return;
    }
    window.open(data.waUrl, "_blank");
  }

  async function report(id: string) {
    const res = await fetch(`/api/app/classifieds/${id}/report`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Signalement impossible");
      return;
    }
    toast.success("Annonce signalée au syndic. Merci de veiller au bien vivre ensemble.");
    setDetail(null);
  }

  async function mineAction(id: string, action: "renew" | "sold" | "delete") {
    const res = await fetch(`/api/app/classifieds/${id}`, {
      method: action === "delete" ? "DELETE" : "PATCH",
      headers: { "Content-Type": "application/json" },
      body: action === "delete" ? undefined : JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    toast.success(
      action === "renew" ? "Annonce renouvelée pour 14 jours." : action === "sold" ? "Annonce marquée vendue." : "Annonce supprimée."
    );
    setDetail(null);
    await load();
  }

  const filtered = items.filter((c) => {
    if (filter !== "ALL" && c.categorie !== filter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return c.titre.toLowerCase().includes(q) || c.description.toLowerCase().includes(q);
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Petites annonces</h1>
          <p className="mt-1 text-sm text-muted-foreground">Le Boncoin, mais uniquement entre voisins vérifiés.</p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" /> Publier
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Nouvelle annonce</DialogTitle>
              <DialogDescription>Visible uniquement par les résidents de votre résidence pendant 14 jours.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Catégorie</Label>
                <Select value={form.categorie} onValueChange={(v) => setForm({ ...form, categorie: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.values(CLASSIFIED_CATEGORIES).map((c) => (
                      <SelectItem key={c} value={c}>{CLASSIFIED_CATEGORY_LABELS[c]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="cl-title">Titre</Label>
                <Input id="cl-title" placeholder="Ex : Vélo d'appartement presque neuf" value={form.titre} onChange={(e) => setForm({ ...form, titre: e.target.value })} />
              </div>
              {form.categorie === "VENTE" || form.categorie === "SERVICE" ? (
                <div className="space-y-2">
                  <Label htmlFor="cl-prix">Prix (FCFA)</Label>
                  <Input id="cl-prix" type="number" min="0" placeholder="15000" value={form.prix} onChange={(e) => setForm({ ...form, prix: e.target.value })} />
                </div>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="cl-desc">Description</Label>
                <Textarea id="cl-desc" rows={4} placeholder="Décrivez votre annonce…" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Photos ({photos.length}/3)</Label>
                <div className="flex flex-wrap gap-2">
                  {photos.map((p, i) => (
                    <div key={i} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p} alt={`photo ${i + 1}`} className="h-16 w-16 rounded-lg border object-cover" />
                      <button
                        type="button"
                        aria-label="Retirer la photo"
                        className="absolute -right-1.5 -top-1.5 rounded-full bg-red-600 p-0.5 text-white"
                        onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {photos.length < 3 && (
                    <label className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-muted-foreground hover:bg-muted">
                      <ImagePlus className="h-5 w-5" />
                      <span className="text-[10px]">Ajouter</span>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={onPickPhoto} />
                    </label>
                  )}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
              <Button onClick={publish} disabled={publishing} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {publishing ? "Publication…" : "Publier"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Rechercher une annonce…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-full sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Toutes catégories</SelectItem>
            {Object.values(CLASSIFIED_CATEGORIES).map((c) => (
              <SelectItem key={c} value={c}>{CLASSIFIED_CATEGORY_LABELS[c]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && filtered.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">Aucune annonce pour le moment.</Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {filtered.map((c) => {
          const Icon = CATEGORY_ICONS[c.categorie] ?? Tag;
          return (
            <Card key={c.id} className={cn("cursor-pointer transition-colors hover:bg-muted/40", c.statut === "SOLD" && "opacity-70")}>
              <CardContent className="p-4" onClick={() => setDetail(c)}>
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                    <Icon className="h-3.5 w-3.5" /> {CLASSIFIED_CATEGORY_LABELS[c.categorie]}
                  </span>
                  {c.statut === "SOLD" && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-700">Vendu</span>}
                </div>
                {c.photos[0] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.photos[0]} alt={c.titre} className="mt-2 h-36 w-full rounded-xl border object-cover" />
                )}
                <p className="mt-2 line-clamp-1 font-semibold">{c.titre}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{c.description}</p>
                <div className="mt-2 flex items-center justify-between">
                  <p className="text-sm font-bold text-emerald-700">
                    {c.prix != null ? `${c.prix.toLocaleString("fr-FR")} FCFA` : c.categorie === "DON" ? "Gratuit" : "—"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{timeAgo(c.createdAt)}</p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Détail annonce */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.titre}</DialogTitle>
                <DialogDescription>
                  {CLASSIFIED_CATEGORY_LABELS[detail.categorie]} · {detail.logementName} · {detail.authorName}
                </DialogDescription>
              </DialogHeader>
              {detail.photos.length > 0 && (
                <div className="flex gap-2 overflow-x-auto">
                  {detail.photos.map((p, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={i} src={p} alt={`photo ${i + 1}`} className="h-44 rounded-xl border object-cover" />
                  ))}
                </div>
              )}
              <p className="whitespace-pre-wrap text-sm text-foreground/90">{detail.description}</p>
              <p className="text-lg font-bold text-emerald-700">
                {detail.prix != null ? `${detail.prix.toLocaleString("fr-FR")} FCFA` : detail.categorie === "DON" ? "Gratuit" : "Prix à discuter"}
              </p>
              {!detail.mine && detail.statut === "ACTIVE" && (
                <div className="flex flex-wrap gap-2">
                  <Button className="flex-1 gap-2" onClick={() => contactWhatsApp(detail.id)}>
                    <MessageCircle className="h-4 w-4" /> Contacter par WhatsApp
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" className="gap-2 text-amber-700 hover:bg-amber-50">
                        <ShieldAlert className="h-4 w-4" /> Signaler
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Signaler cette annonce ?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Le syndic sera notifié immédiatement et pourra la supprimer en un clic.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction onClick={() => report(detail.id)}>Signaler</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
              {detail.mine && (
                <div className="flex flex-wrap gap-2">
                  {detail.statut === "ACTIVE" && (
                    <>
                      <Button variant="outline" className="flex-1" onClick={() => contactWhatsApp(detail.id)}>
                        <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp
                      </Button>
                      <Button variant="outline" className="flex-1" disabled={(detail.renewedCount ?? 0) >= 1} onClick={() => mineAction(detail.id, "renew")}>
                        Renouveler (1 fois)
                      </Button>
                      <Button variant="outline" className="flex-1" onClick={() => mineAction(detail.id, "sold")}>
                        Marquer vendu
                      </Button>
                    </>
                  )}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" className="w-full gap-2 text-red-600 hover:bg-red-50">
                        <Trash2 className="h-4 w-4" /> Supprimer l&apos;annonce
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer cette annonce ?</AlertDialogTitle>
                        <AlertDialogDescription>Cette action est définitive.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => mineAction(detail.id, "delete")}>
                          Supprimer
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
