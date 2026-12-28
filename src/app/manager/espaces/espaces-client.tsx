"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dumbbell, PartyPopper, Pencil, Plus, Trash2, Volleyball, Waves } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type EspaceDto = {
  id: string;
  name: string;
  icon: string;
  capacity: number;
  openHour: number;
  closeHour: number;
  slotMinutes: number;
  active: boolean;
};

const ICONS = [
  { value: "Waves", label: "Piscine", icon: Waves },
  { value: "Dumbbell", label: "Sport", icon: Dumbbell },
  { value: "Volleyball", label: "Tennis", icon: Volleyball },
  { value: "PartyPopper", label: "Fête", icon: PartyPopper },
];

function IconOf({ icon, className }: { icon: string; className?: string }) {
  const I = ICONS.find((i) => i.value === icon)?.icon ?? Waves;
  return <I className={className} />;
}

const EMPTY_FORM = { name: "", icon: "Waves", capacity: "2", openHour: "8", closeHour: "22", slotMinutes: "120" };

export function EspacesClient({ espaces: initial }: { espaces: EspaceDto[] }) {
  const router = useRouter();
  const [espaces, setEspaces] = useState(initial);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<EspaceDto | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/manager/espaces");
    const data = await res.json();
    if (res.ok) setEspaces(data.espaces);
    router.refresh();
  }

  async function create() {
    setBusy(true);
    const res = await fetch("/api/manager/espaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        icon: form.icon,
        capacity: Number(form.capacity) || 1,
        openHour: Number(form.openHour),
        closeHour: Number(form.closeHour),
        slotMinutes: Number(form.slotMinutes),
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Création impossible");
      return;
    }
    toast.success("Espace créé — les résidents peuvent maintenant réserver.");
    setCreateOpen(false);
    setForm(EMPTY_FORM);
    await load();
  }

  async function update() {
    if (!editing) return;
    setBusy(true);
    const res = await fetch("/api/manager/espaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editing.id,
        name: editing.name,
        icon: editing.icon,
        capacity: editing.capacity,
        openHour: editing.openHour,
        closeHour: editing.closeHour,
        slotMinutes: editing.slotMinutes,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error ?? "Modification impossible");
      return;
    }
    toast.success("Espace mis à jour.");
    setEditing(null);
    await load();
  }

  async function toggleActive(e: EspaceDto) {
    await fetch("/api/manager/espaces", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: e.id, active: !e.active }),
    });
    await load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/manager/espaces?id=${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Suppression impossible");
      return;
    }
    toast.success("Espace supprimé avec ses réservations.");
    await load();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Espaces communs</h1>
          <p className="mt-1 text-sm text-muted-foreground">Piscine, tennis, salle de sport, salle de fête… avec capacité et horaires.</p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Plus className="mr-1.5 h-4 w-4" /> Créer un espace
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nouvel espace commun</DialogTitle>
              <DialogDescription>Les résidents réservent par créneaux — maximum 2 réservations actives par logement.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="es-name">Nom</Label>
                <Input id="es-name" placeholder="Ex : Piscine" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Icône</Label>
                <div className="flex gap-2">
                  {ICONS.map((i) => (
                    <button
                      key={i.value}
                      type="button"
                      onClick={() => setForm({ ...form, icon: i.value })}
                      className={cn(
                        "flex flex-1 flex-col items-center gap-1 rounded-xl border p-3 text-xs font-medium transition-colors",
                        form.icon === i.value ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "text-muted-foreground hover:bg-muted"
                      )}
                    >
                      <i.icon className="h-5 w-5" /> {i.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="es-cap">Capacité (logements / créneau)</Label>
                  <Input id="es-cap" type="number" min="1" max="50" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="es-slot">Durée d&apos;un créneau (min)</Label>
                  <Input id="es-slot" type="number" min="30" max="480" step="30" value={form.slotMinutes} onChange={(e) => setForm({ ...form, slotMinutes: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="es-open">Ouverture</Label>
                  <Input id="es-open" type="number" min="0" max="23" value={form.openHour} onChange={(e) => setForm({ ...form, openHour: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="es-close">Fermeture</Label>
                  <Input id="es-close" type="number" min="1" max="24" value={form.closeHour} onChange={(e) => setForm({ ...form, closeHour: e.target.value })} />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
              <Button onClick={create} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {busy ? "Création…" : "Créer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {espaces.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          Aucun espace commun. Créez la piscine, le tennis, la salle de sport et la salle de fête.
        </Card>
      )}

      {espaces.map((e) => (
        <Card key={e.id} className={cn(!e.active && "opacity-60")}>
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
              <IconOf icon={e.icon} className="h-6 w-6" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{e.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {e.openHour}h-{e.closeHour}h · créneaux {e.slotMinutes} min · max {e.capacity} logement{e.capacity > 1 ? "s" : ""} / créneau
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="mr-1 flex items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">{e.active ? "Actif" : "Inactif"}</span>
                <Switch checked={e.active} onCheckedChange={() => toggleActive(e)} />
              </div>
              <Button size="sm" variant="outline" onClick={() => setEditing(e)}>
                <Pencil className="mr-1 h-3.5 w-3.5" /> Modifier
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50">
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Supprimer
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Supprimer {e.name} ?</AlertDialogTitle>
                    <AlertDialogDescription>Toutes les réservations de cet espace seront supprimées.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Annuler</AlertDialogCancel>
                    <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => remove(e.id)}>Supprimer</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>
      ))}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Modifier {editing?.name}</DialogTitle>
          </DialogHeader>
          {editing && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Nom</Label>
                  <Input value={editing.name} onChange={(ev) => setEditing({ ...editing, name: ev.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Capacité</Label>
                  <Input type="number" min="1" value={editing.capacity} onChange={(ev) => setEditing({ ...editing, capacity: Number(ev.target.value) })} />
                </div>
                <div className="space-y-2">
                  <Label>Ouverture</Label>
                  <Input type="number" min="0" max="23" value={editing.openHour} onChange={(ev) => setEditing({ ...editing, openHour: Number(ev.target.value) })} />
                </div>
                <div className="space-y-2">
                  <Label>Fermeture</Label>
                  <Input type="number" min="1" max="24" value={editing.closeHour} onChange={(ev) => setEditing({ ...editing, closeHour: Number(ev.target.value) })} />
                </div>
                <div className="col-span-2 space-y-2">
                  <Label>Durée créneau (min)</Label>
                  <Input type="number" min="30" step="30" value={editing.slotMinutes} onChange={(ev) => setEditing({ ...editing, slotMinutes: Number(ev.target.value) })} />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
                <Button onClick={update} disabled={busy} className="bg-emerald-600 text-white hover:bg-emerald-700">Enregistrer</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
