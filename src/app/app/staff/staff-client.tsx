"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Baby,
  CalendarCog,
  Download,
  Leaf,
  Loader2,
  PauseCircle,
  PlayCircle,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  WashingMachine,
} from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { STAFF_TYPE_LABELS, STAFF_TYPES } from "@/lib/constants";
import { staffQrPayload } from "@/lib/qr";
import { cn, formatTime, formatDateTime } from "@/lib/utils";

type AssignmentDto = {
  id: string;
  logementId: string;
  logementName: string;
  days: number[];
  startHour: number;
  endHour: number;
};

type HoraireDto = {
  id: string;
  entree: string;
  sortie: string | null;
  logementName?: string;
  alerte: string[];
};

type StaffDto = {
  id: string;
  name: string;
  phone: string | null;
  type: string;
  qrCode: string;
  active: boolean;
  assignments: AssignmentDto[];
  todayArrival: string | null;
  todayDeparture: string | null;
  onSite: boolean;
  weekMinutes: number;
  recentHoraires: HoraireDto[];
};

type LogementOption = { id: string; name: string };

const TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  NOUNOU: Baby,
  FEMME_DE_MENAGE: WashingMachine,
  CHAUFFEUR: Loader2,
  CUISINIER: UtensilsCrossed,
  JARDINIER: Leaf,
};

const DAY_LABELS = ["", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function weekTotalLabel(minutes: number) {
  return `${Math.floor(minutes / 60)}h${String(Math.round(minutes % 60)).padStart(2, "0")}`;
}

export function StaffClient() {
  const [staffList, setStaffList] = useState<StaffDto[]>([]);
  const [logements, setLogements] = useState<LogementOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<StaffDto | null>(null);
  const [qrStaff, setQrStaff] = useState<StaffDto | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingPlanning, setEditingPlanning] = useState(false);
  const [planningForm, setPlanningForm] = useState<AssignmentDto[]>([]);
  const [savingPlanning, setSavingPlanning] = useState(false);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    type: "NOUNOU",
    logementId: "",
    days: [1, 2, 3, 4, 5] as number[],
    startHour: "8",
    endHour: "18",
  });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/app/staff");
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      toast.error(data.error ?? "Erreur de chargement");
      return;
    }
    setStaffList(data.staff);
    setLogements(data.logements ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createStaff() {
    if (!form.name.trim() || !form.logementId) {
      toast.error("Nom et logement requis.");
      return;
    }
    setCreating(true);
    const res = await fetch("/api/app/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        phone: form.phone.trim() || undefined,
        type: form.type,
        assignments: [
          {
            logementId: form.logementId,
            days: form.days,
            startHour: Number(form.startHour) || 8,
            endHour: Number(form.endHour) || 18,
          },
        ],
      }),
    });
    const data = await res.json();
    setCreating(false);
    if (!res.ok) {
      toast.error(data.error ?? "Création impossible");
      return;
    }
    toast.success(`${form.name.trim()} déclaré(e). Imprimez son QR : chaque scan d'entrée / sortie marque le début et la fin du service.`);
    setCreateOpen(false);
    setForm({ name: "", phone: "", type: "NOUNOU", logementId: "", days: [1, 2, 3, 4, 5], startHour: "8", endHour: "18" });
    await load();
  }

  async function toggleActive(s: StaffDto) {
    const res = await fetch(`/api/app/staff/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !s.active }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    toast.success(s.active ? "Personnel désactivé (QR refusé à la guérite)." : "Personnel réactivé.");
    await load();
  }

  async function removeStaff(id: string) {
    const res = await fetch(`/api/app/staff/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Suppression impossible");
      return;
    }
    toast.success("Personnel supprimé avec son historique.");
    setDetail(null);
    await load();
  }

  async function openDetail(s: StaffDto) {
    const res = await fetch(`/api/app/staff/${s.id}`);
    const data = await res.json();
    if (res.ok) {
      setDetail({ ...s, recentHoraires: data.staff.horaires, assignments: data.staff.assignments });
      setEditingPlanning(false);
    } else {
      setDetail(s);
    }
  }

  function startPlanningEdit() {
    if (!detail) return;
    setPlanningForm(detail.assignments.map((a) => ({ ...a, days: [...a.days] })));
    setEditingPlanning(true);
  }

  async function savePlanning() {
    if (!detail) return;
    setSavingPlanning(true);
    const res = await fetch(`/api/app/staff/${detail.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assignments: planningForm.map((a) => ({
          logementId: a.logementId,
          days: a.days,
          startHour: a.startHour,
          endHour: a.endHour,
        })),
      }),
    });
    const data = await res.json();
    setSavingPlanning(false);
    if (!res.ok) {
      toast.error(data.error ?? "Enregistrement impossible");
      return;
    }
    toast.success("Planning mis à jour — les alertes jour non prévu / hors horaire utilisent ce planning.");
    setEditingPlanning(false);
    const list = staffList.find((s) => s.id === detail.id);
    if (list) await openDetail({ ...list, assignments: planningForm });
    await load();
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter((s) => s.name.toLowerCase().includes(q) || (STAFF_TYPE_LABELS[s.type] ?? "").toLowerCase().includes(q));
  }, [staffList, search]);

  const onSiteCount = staffList.filter((s) => s.onSite && s.active).length;

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mon personnel</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {onSiteCount > 0 ? `${onSiteCount} membre${onSiteCount > 1 ? "s" : ""} en service maintenant` : "Suivi automatique par QR à la guérite"}
          </p>
        </div>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button className="bg-emerald-600 text-white hover:bg-emerald-700">
              <Sparkles className="mr-1.5 h-4 w-4" /> Ajouter
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Déclarer un membre du personnel</DialogTitle>
              <DialogDescription>
                Chaque scan de son QR à la guérite enregistre automatiquement son entrée et sa sortie.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="st-name">Nom complet</Label>
                  <Input id="st-name" placeholder="Ex : Fatou Sow" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="st-type">Type</Label>
                  <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.values(STAFF_TYPES).map((t) => (
                        <SelectItem key={t} value={t}>{STAFF_TYPE_LABELS[t]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-phone">Téléphone (optionnel)</Label>
                <Input id="st-phone" placeholder="+221 77 000 00 00" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Logement</Label>
                <Select value={form.logementId || undefined} onValueChange={(v) => setForm({ ...form, logementId: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Choisir un logement" /></SelectTrigger>
                  <SelectContent>
                    {logements.map((l) => (
                      <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {logements.length === 0 && (
                  <p className="text-xs text-amber-700">Aucun logement détecté — rattaché automatiquement à votre logement principal à la première déclaration.</p>
                )}
              </div>
              <div className="space-y-2">
                <Label>Jours prévus</Label>
                <div className="flex gap-1.5">
                  {DAY_LABELS.slice(1).map((d, idx) => {
                    const day = idx + 1;
                    const active = form.days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        className={cn(
                          "flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors",
                          active ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted"
                        )}
                        onClick={() =>
                          setForm({
                            ...form,
                            days: active ? form.days.filter((x) => x !== day) : [...form.days, day].sort(),
                          })
                        }
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="st-start">Heure d&apos;arrivée autorisée</Label>
                  <Input id="st-start" type="number" min="0" max="23" value={form.startHour} onChange={(e) => setForm({ ...form, startHour: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="st-end">Heure de sortie autorisée</Label>
                  <Input id="st-end" type="number" min="1" max="24" value={form.endHour} onChange={(e) => setForm({ ...form, endHour: e.target.value })} />
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
              <Button onClick={createStaff} disabled={creating} className="bg-emerald-600 text-white hover:bg-emerald-700">
                {creating ? "Création…" : "Déclarer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Rechercher un membre du personnel…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && filtered.length === 0 && (
        <Card className="p-10 text-center">
          <WashingMachine className="mx-auto h-9 w-9 text-muted-foreground/40" />
          <p className="mt-3 text-sm text-muted-foreground">
            Aucun membre du personnel déclaré. Ajoutez votre nounou, femme de ménage, chauffeur… et imprimez son QR personnel.
          </p>
        </Card>
      )}

      {filtered.map((s) => {
        const Icon = TYPE_ICONS[s.type] ?? WashingMachine;
        return (
          <Card key={s.id} className={cn(!s.active && "opacity-60")}>
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <Icon className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openDetail(s)}>
                <p className="flex items-center gap-2 font-semibold">
                  {s.name}
                  {s.onSite && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">En service</span>
                  )}
                  {!s.active && <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-600">Désactivé</span>}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {STAFF_TYPE_LABELS[s.type] ?? s.type} · {s.assignments.map((a) => a.logementName).join(", ")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.todayArrival
                    ? `Aujourd'hui : arrivée ${formatTime(s.todayArrival)}${s.todayDeparture ? ` · départ ${formatTime(s.todayDeparture)}` : ""}`
                    : "Pas de service aujourd'hui"}
                  {" · "}Semaine : <b>{weekTotalLabel(s.weekMinutes)}</b>
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setQrStaff(s)}>
                  <QrCode className="mr-1 h-3.5 w-3.5" /> QR
                </Button>
                <Button size="sm" variant="outline" className="text-amber-700 hover:bg-amber-50" onClick={() => toggleActive(s)}>
                  {s.active ? <PauseCircle className="mr-1 h-3.5 w-3.5" /> : <PlayCircle className="mr-1 h-3.5 w-3.5" />}
                  {s.active ? "Pause" : "Activer"}
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* QR personnel */}
      <Dialog open={qrStaff !== null} onOpenChange={(open) => !open && setQrStaff(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>QR personnel — {qrStaff?.name}</DialogTitle>
            <DialogDescription>
              À imprimer et remettre au membre du personnel. Entrée = début de service, sortie = fin de service.
            </DialogDescription>
          </DialogHeader>
          {qrStaff && (
            <div className="flex flex-col items-center gap-3">
              <QrImage value={staffQrPayload(qrStaff.qrCode)} size={220} />
              <p className="rounded bg-muted px-2 py-1 font-mono text-xs">{qrStaff.qrCode}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Fiche personnel */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.name}</DialogTitle>
                <DialogDescription>
                  {STAFF_TYPE_LABELS[detail.type]} · {detail.assignments.map((a) => `${a.logementName} (${a.days.map((d) => DAY_LABELS[d]).join(", ")} ${a.startHour}h-${a.endHour}h)`).join(" · ")}
                </DialogDescription>
              </DialogHeader>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 gap-2" onClick={() => {
                  const month = new Date().toISOString().slice(0, 7);
                  window.open(`/api/app/staff/${detail.id}/export?month=${month}`, "_blank");
                }}>
                  <Download className="h-4 w-4" /> Export PDF du mois
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" className="gap-2 text-red-600 hover:bg-red-50">
                      <Trash2 className="h-4 w-4" /> Supprimer
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Supprimer {detail.name} ?</AlertDialogTitle>
                      <AlertDialogDescription>L&apos;historique des heures sera également supprimé. Action définitive.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuler</AlertDialogCancel>
                      <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={() => removeStaff(detail.id)}>Supprimer</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Planning hebdomadaire</p>
                  {!editingPlanning && (
                    <Button size="sm" variant="outline" onClick={startPlanningEdit}>
                      <CalendarCog className="mr-1 h-3.5 w-3.5" /> Modifier
                    </Button>
                  )}
                  {editingPlanning && (
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setEditingPlanning(false)}>Annuler</Button>
                      <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={savingPlanning} onClick={savePlanning}>
                        {savingPlanning ? "Enregistrement…" : "Enregistrer"}
                      </Button>
                    </div>
                  )}
                </div>
                {!editingPlanning ? (
                  <div className="rounded-xl border p-3">
                    {detail.assignments.length === 0 && <p className="text-sm text-muted-foreground">Aucun logement rattaché.</p>}
                    {detail.assignments.map((a) => (
                      <p key={a.id} className="text-sm">
                        <b>{a.logementName}</b> : {a.days.length ? a.days.map((d) => DAY_LABELS[d]).join(", ") : "aucun jour"} · {a.startHour}h-{a.endHour}h
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {planningForm.map((a, idx) => (
                      <div key={a.id} className="rounded-xl border p-3">
                        <p className="mb-2 text-sm font-semibold">{a.logementName}</p>
                        <div className="mb-2 flex gap-1.5">
                          {DAY_LABELS.slice(1).map((d, di) => {
                            const day = di + 1;
                            const active = a.days.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                className={cn(
                                  "flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors",
                                  active ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted"
                                )}
                                onClick={() => {
                                  const next = [...planningForm];
                                  next[idx] = {
                                    ...a,
                                    days: active ? a.days.filter((x) => x !== day) : [...a.days, day].sort(),
                                  };
                                  setPlanningForm(next);
                                }}
                              >
                                {d}
                              </button>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <Label className="text-xs">Arrivée autorisée</Label>
                            <Input
                              type="number"
                              min="0"
                              max="23"
                              value={a.startHour}
                              onChange={(e) => {
                                const next = [...planningForm];
                                next[idx] = { ...a, startHour: Math.max(0, Math.min(23, Number(e.target.value) || 0)) };
                                setPlanningForm(next);
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Sortie autorisée</Label>
                            <Input
                              type="number"
                              min="1"
                              max="24"
                              value={a.endHour}
                              onChange={(e) => {
                                const next = [...planningForm];
                                next[idx] = { ...a, endHour: Math.max(1, Math.min(24, Number(e.target.value) || 1)) };
                                setPlanningForm(next);
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border p-3">
                {detail.recentHoraires.length === 0 && <p className="text-sm text-muted-foreground">Aucun service enregistré pour le moment.</p>}
                {detail.recentHoraires.map((h) => {
                  const minutes = h.sortie ? Math.round((new Date(h.sortie).getTime() - new Date(h.entree).getTime()) / 60000) : null;
                  return (
                    <div key={h.id} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                      <div>
                        <p className="font-medium">
                          {formatDateTime(h.entree)} → {h.sortie ? formatTime(h.sortie) : "en cours"}
                          {h.logementName && <span className="ml-1.5 text-xs text-muted-foreground">({h.logementName})</span>}
                        </p>
                        {h.alerte.length > 0 && (
                          <p className="mt-0.5 text-[11px] font-semibold text-amber-700">
                            {h.alerte.includes("JOUR_NON_PREVU") && "Jour non prévu au planning "}
                            {h.alerte.includes("HORS_HORAIRE") && "Sortie après l'horaire"}
                          </p>
                        )}
                      </div>
                      <span className="font-semibold">{minutes != null ? weekTotalLabel(minutes) : "—"}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
