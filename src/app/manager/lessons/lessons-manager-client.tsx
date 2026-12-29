"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Clock, ImagePlus, Plus, ShieldX, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { COURS_CATEGORY_LABELS, COURS_CATEGORIES } from "@/lib/constants";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type Disponibilites } from "@/lib/amenities";
import { cn } from "@/lib/utils";

type PrestataireDto = {
  id: string;
  name: string;
  photo: string | null;
  categories: string[];
  pricePerHour: number;
  bio: string | null;
  disponibilites: Disponibilites;
  isValidated: boolean;
  rating: number;
  ratingCount: number;
  reservationsCount: number;
  avisCount: number;
};

const DAYS = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const HOUR_OPTIONS = Array.from({ length: 25 }, (_, i) => i);

/** Éditeur de disponibilités hebdomadaires : plage horaire par jour. */
function DispoEditor({ value, onChange }: { value: Disponibilites; onChange: (d: Disponibilites) => void }) {
  const toggleDay = (day: number) => {
    const key = String(day);
    if (value[key]) {
      const next = { ...value };
      delete next[key];
      onChange(next);
    } else {
      onChange({ ...value, [key]: { startHour: 16, endHour: 20 } });
    }
  };
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <Clock className="h-4 w-4" /> Disponibilités hebdomadaires
      </p>
      <p className="text-xs text-muted-foreground">Jour désactivé = prof indisponible ce jour-là (par défaut si tout est vide : 8h-22h).</p>
      {[1, 2, 3, 4, 5, 6, 7].map((day) => {
        const range = value[String(day)];
        return (
          <div key={day} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => toggleDay(day)}
              className={cn(
                "w-28 shrink-0 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors",
                range ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted"
              )}
            >
              {DAYS[day]}
            </button>
            {range ? (
              <div className="flex flex-1 items-center gap-2">
                <Select
                  value={String(range.startHour)}
                  onValueChange={(v) => onChange({ ...value, [String(day)]: { ...range, startHour: Number(v) } })}
                >
                  <SelectTrigger className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {HOUR_OPTIONS.filter((h) => h < range.endHour).map((h) => (
                      <SelectItem key={h} value={String(h)}>{h}h00</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">→</span>
                <Select
                  value={String(range.endHour)}
                  onValueChange={(v) => onChange({ ...value, [String(day)]: { ...range, endHour: Number(v) } })}
                >
                  <SelectTrigger className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {HOUR_OPTIONS.filter((h) => h > range.startHour).map((h) => (
                      <SelectItem key={h} value={String(h)}>{h}h00</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="flex-1 text-xs text-muted-foreground">Indisponible</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Compresse une image (max 600px, JPEG 70%). */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 600 / Math.max(img.width, img.height));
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

export function LessonsManagerClient() {
  const [items, setItems] = useState<PrestataireDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<PrestataireDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    pricePerHour: "5000",
    bio: "",
    photo: "" as string,
    categories: [] as string[],
    disponibilites: {} as Disponibilites,
  });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/manager/lessons");
    const data = await res.json();
    setLoading(false);
    if (res.ok) setItems(data.prestataires);
    else toast.error(data.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onPickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressImage(file);
      setForm((f) => ({ ...f, photo: dataUrl }));
    } catch {
      toast.error("Image illisible.");
    }
  }

  async function create() {
    if (!form.name.trim() || form.categories.length === 0) {
      toast.error("Nom et au moins une matière requis.");
      return;
    }
    setBusy(true);
    const res = await fetch("/api/manager/lessons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        categories: form.categories,
        pricePerHour: Number(form.pricePerHour) || 5000,
        bio: form.bio.trim() || undefined,
        photo: form.photo || undefined,
        disponibilites: form.disponibilites,
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Création impossible");
      return;
    }
    toast.success("Prestataire ajouté et validé — visible par les résidents.");
    setCreateOpen(false);
    setForm({ name: "", pricePerHour: "5000", bio: "", photo: "", categories: [], disponibilites: {} });
    await load();
  }

  async function saveDispo() {
    if (!editing) return;
    setBusy(true);
    const res = await fetch("/api/manager/lessons", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editing.id, disponibilites: editing.disponibilites }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Enregistrement impossible");
      return;
    }
    toast.success("Disponibilités mises à jour — les résidents ne peuvent réserver que dans ces plages.");
    setEditing(null);
    await load();
  }

  async function toggleValidate(p: PrestataireDto) {
    const res = await fetch("/api/manager/lessons", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, isValidated: !p.isValidated }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error ?? "Action impossible");
      return;
    }
    toast.success(p.isValidated ? "Prestataire suspendu (masqué des résidents)." : "Prestataire validé.");
    await load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/manager/lessons?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Suppression impossible");
      return;
    }
    toast.success("Prestataire supprimé avec ses réservations et avis.");
    await load();
  }

  function dispoLabel(dispo: Disponibilites): string {
    const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => dispo[String(d)]);
    if (days.length === 0) return "Dispo par défaut : tous les jours 8h-22h";
    return days
      .map((d) => {
        const range = dispo[String(d)];
        if (!range) return "";
        return `${DAYS[d]?.slice(0, 3) ?? ""} ${range.startHour}h-${range.endHour}h`;
      })
      .filter(Boolean)
      .join(" · ");
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cours à domicile</h1>
          <p className="mt-1 text-sm text-muted-foreground">Validez les profs et coachs autorisés à intervenir dans la résidence.</p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" /> Ajouter un prof
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Nouveau prestataire</DialogTitle>
              <DialogDescription>Ajouté par le syndic = validé d&apos;office.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.photo || "/icons/icon-192.svg"} alt="" className="h-16 w-16 rounded-xl border object-cover" />
                <label className="cursor-pointer rounded-lg border border-dashed px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted">
                  <ImagePlus className="mr-1 inline h-3.5 w-3.5" /> Photo
                  <input type="file" accept="image/*" className="hidden" onChange={onPickPhoto} />
                </label>
              </div>
              <div className="space-y-2">
                <Label htmlFor="pr-name">Nom</Label>
                <Input id="pr-name" placeholder="Ex : M. Diop — Maths" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Matières</Label>
                <div className="flex flex-wrap gap-1.5">
                  {Object.values(COURS_CATEGORIES).map((c) => {
                    const active = form.categories.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                          active ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted"
                        )}
                        onClick={() =>
                          setForm({ ...form, categories: active ? form.categories.filter((x) => x !== c) : [...form.categories, c] })
                        }
                      >
                        {COURS_CATEGORY_LABELS[c]}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="pr-price">Prix / heure (FCFA)</Label>
                  <Input id="pr-price" type="number" min="500" step="500" value={form.pricePerHour} onChange={(e) => setForm({ ...form, pricePerHour: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pr-bio">Bio courte</Label>
                  <Input id="pr-bio" placeholder="Ex : 8 ans d'expérience" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
                </div>
              </div>
              <DispoEditor value={form.disponibilites} onChange={(d) => setForm({ ...form, disponibilites: d })} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
              <Button onClick={create} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">Ajouter</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && items.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">Aucun prestataire ajouté.</Card>
      )}

      {items.map((p) => (
        <Card key={p.id} className={cn(!p.isValidated && "opacity-60")}>
          <CardContent className="flex items-center gap-3 p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.photo || "/icons/icon-192.svg"} alt="" className="h-12 w-12 rounded-xl border object-cover" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{p.name}</p>
              <p className="text-xs text-muted-foreground">
                {p.categories.map((c) => COURS_CATEGORY_LABELS[c] ?? c).join(", ")} · {p.pricePerHour.toLocaleString("fr-FR")} FCFA/h ·{" "}
                {p.rating > 0 ? `${p.rating.toFixed(1)}/5 (${p.ratingCount})` : "pas encore noté"} · {p.reservationsCount} réservation{p.reservationsCount > 1 ? "s" : ""}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{dispoLabel(p.disponibilites)}</p>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                <Clock className="mr-1 h-3.5 w-3.5" /> Dispo
              </Button>
              <Button size="sm" variant="outline" className={p.isValidated ? "text-amber-700 hover:bg-amber-50" : "text-emerald-700 hover:bg-emerald-50"} onClick={() => toggleValidate(p)}>
                {p.isValidated ? <ShieldX className="mr-1 h-3.5 w-3.5" /> : <BadgeCheck className="mr-1 h-3.5 w-3.5" />}
                {p.isValidated ? "Suspendre" : "Valider"}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Supprimer {p.name} ?</AlertDialogTitle>
                    <AlertDialogDescription>Ses réservations et avis seront également supprimés.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(p.id)}>Supprimer</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Édition des disponibilités */}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Disponibilités — {editing?.name}</DialogTitle>
            <DialogDescription>Les résidents ne peuvent réserver que dans ces plages horaires.</DialogDescription>
          </DialogHeader>
          {editing && (
            <>
              <DispoEditor value={editing.disponibilites} onChange={(d) => setEditing({ ...editing, disponibilites: d })} />
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
                <Button onClick={saveDispo} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">Enregistrer</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
