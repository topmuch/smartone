"use client";

// ─────────────────────────────────────────────────────────────
// Smart Cité — MON PERSONNEL (points 17 à 21)
// • Une seule source de vérité : le personnel déclaré ici EST la personne de
//   « Ma maison en direct » et n'apparaît JAMAIS dans les invitations.
// • Cartes : photo, nom, rôle, jours et horaires autorisés (Lun-Sam 7h30-18h30),
//   statut du jour depuis les scans réels (arrivée à 7h42, en retard, jour de
//   repos…), heures de la semaine calculées depuis la guérite.
// • Point 18 : « Suspendre l'accès » (orange, réversible) et « Retirer
//   définitivement » (rouge, carte révoquée immédiatement + journal).
// • Point 19 : déclaration avec photo obligatoire, WhatsApp obligatoire (carte
//   QR envoyée automatiquement), pièce d'identité jamais affichée en entier,
//   logement verrouillé sur celui du résident connecté.
// • Point 20 : horaires à la minute, tolérance réglable (±30 min sans alerte),
//   jour exceptionnel pour un samedi ponctuel.
// • Point 21 : date de début, salaire mensuel, avances, récapitulatif de fin de
//   mois et « Autorisée à récupérer [enfant] à l'école » (sync Smart School).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Baby,
  CalendarCog,
  CalendarPlus,
  Download,
  Leaf,
  Loader2,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  WashingMachine,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { UserAvatar } from "@/components/smartone/UserAvatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { STAFF_TYPE_LABELS, STAFF_TYPES } from "@/lib/constants";
import { staffQrPayload } from "@/lib/qr";
import { cn, formatTime, formatDateTime } from "@/lib/utils";

type AssignmentDto = {
  id: string;
  logementId: string;
  logementName: string;
  days: number[];
  daysLabel?: string;
  startHour: number;
  startMinute?: number;
  endHour: number;
  endMinute?: number;
  fenetreLabel?: string;
  toleranceBefore?: number;
  toleranceAfter?: number;
};

type ExceptionDto = { id: string; date: string; startMin: number; endMin: number; note: string | null };

type HoraireDto = {
  id: string;
  entree: string;
  sortie: string | null;
  logementName?: string;
  alerte: string[];
};

type RecapDto = {
  mois: string;
  joursTravailles: number;
  retards: number;
  absences: number;
  salaireBase: number | null;
  avances: number;
  salaireAPayer: number | null;
};

type StaffDto = {
  id: string;
  name: string;
  phone: string | null;
  photo: string | null;
  type: string;
  qrCode: string;
  active: boolean;
  startDate: string | null;
  monthlySalary: number | null;
  advancesPaid: number;
  recupereEnfant: boolean;
  whatsappCardStatus: string | null;
  whatsappCardSentAt: string | null;
  idNumberMasked: string | null;
  assignments: AssignmentDto[];
  exceptions: ExceptionDto[];
  statutJour: { code: string; label: string };
  todayArrival: string | null;
  todayDeparture: string | null;
  onSite: boolean;
  weekMinutes: number;
  recentHoraires: HoraireDto[];
  recap?: RecapDto;
};

type LogementOption = { id: string; name: string; isPrimary?: boolean };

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

function fcfa(n: number | null) {
  if (n == null) return "—";
  return `${Math.round(n).toLocaleString("fr-FR")} FCFA`;
}

export function StaffClient() {
  const [staffList, setStaffList] = useState<StaffDto[]>([]);
  const [logements, setLogements] = useState<LogementOption[]>([]);
  const [enfants, setEnfants] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<StaffDto | null>(null);
  const [qrStaff, setQrStaff] = useState<StaffDto | null>(null);
  const [editingPlanning, setEditingPlanning] = useState(false);
  const [planningForm, setPlanningForm] = useState<AssignmentDto[]>([]);
  const [savingPlanning, setSavingPlanning] = useState(false);
  const [retirer, setRetirer] = useState<StaffDto | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const primaryLogement = logements.find((l) => l.isPrimary) ?? logements[0] ?? null;

  // ── Formulaire de déclaration (point 19) ──
  const [form, setForm] = useState({
    name: "",
    phone: "",
    photo: "",
    idNumber: "",
    type: "NOUNOU",
    startDate: "",
    monthlySalary: "",
    days: [1, 2, 3, 4, 5, 6] as number[],
    start: "07:30",
    end: "18:30",
    tolerance: "30",
  });
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);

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
    setEnfants(data.enfants ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function uploadPhoto(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/app/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Photo refusée.");
        return;
      }
      setForm((f) => ({ ...f, photo: data.url as string }));
      toast.success("Photo enregistrée.");
    } finally {
      setUploading(false);
    }
  }

  async function createStaff() {
    if (!form.name.trim()) {
      toast.error("Indiquez le nom complet.");
      return;
    }
    if (!form.phone.trim() || form.phone.replace(/\D/g, "").length < 9) {
      toast.error("Le numéro WhatsApp est obligatoire — la carte QR y sera envoyée automatiquement.");
      return;
    }
    if (!form.photo) {
      toast.error("La photo est obligatoire — le vigile doit reconnaître le visage.");
      return;
    }
    setCreating(true);
    const [sh, sm] = form.start.split(":").map(Number);
    const [eh, em] = form.end.split(":").map(Number);
    const res = await fetch("/api/app/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name.trim(),
        phone: form.phone.trim(),
        photo: form.photo,
        idNumber: form.idNumber.trim() || undefined,
        type: form.type,
        startDate: form.startDate || undefined,
        monthlySalary: form.monthlySalary ? Number(form.monthlySalary) : undefined,
        assignments: [
          {
            logementId: primaryLogement?.id,
            days: form.days,
            startHour: sh || 7,
            startMinute: sm || 0,
            endHour: eh || 18,
            endMinute: em || 0,
            toleranceBefore: Number(form.tolerance) || 30,
            toleranceAfter: Number(form.tolerance) || 30,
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
    toast.success(
      `${form.name.trim()} déclaré(e). Carte QR envoyée sur son WhatsApp (${data.whatsappCardStatus === "SENT" ? "envoyée" : data.whatsappCardStatus === "SKIPPED" ? "à partager via le bouton QR" : "préparée"}) — chaque scan d'entrée / sortie marque le service.`,
      { duration: 7000 },
    );
    setCreateOpen(false);
    setForm({ name: "", phone: "", photo: "", idNumber: "", type: "NOUNOU", startDate: "", monthlySalary: "", days: [1, 2, 3, 4, 5, 6], start: "07:30", end: "18:30", tolerance: "30" });
    await load();
  }

  // ── Point 18 : Suspendre l'accès (orange, réversible) ──
  async function suspendre(s: StaffDto) {
    setBusyAction(s.id);
    try {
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
      toast.success(
        s.active
          ? `Accès de ${s.name} SUSPENDU — sa carte est refusée à la guérite jusqu'à reprise.`
          : `Service de ${s.name} réactivé — sa carte passe de nouveau.`,
      );
      await load();
    } finally {
      setBusyAction(null);
    }
  }

  // ── Point 18 : Retirer définitivement (rouge, carte révoquée + journal) ──
  async function retirerDefinitivement() {
    if (!retirer) return;
    setBusyAction(retirer.id);
    try {
      const res = await fetch(`/api/app/staff/${retirer.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Retrait impossible");
        return;
      }
      toast.success(data.note ?? `${retirer.name} a été retiré définitivement.`);
      setRetirer(null);
      setDetail(null);
      await load();
    } finally {
      setBusyAction(null);
    }
  }

  async function toggleRecupereEnfant(s: StaffDto, value: boolean) {
    setBusyAction(s.id);
    try {
      const res = await fetch(`/api/app/staff/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recupereEnfant: value }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Action impossible");
        return;
      }
      for (const note of (data.notes ?? []) as string[]) toast.info(note, { duration: 6000 });
      await load();
      if (detail?.id === s.id) await openDetail(s);
    } finally {
      setBusyAction(null);
    }
  }

  async function openDetail(s: StaffDto) {
    const res = await fetch(`/api/app/staff/${s.id}`);
    const data = await res.json();
    if (res.ok) {
      setDetail({
        ...s,
        recap: data.staff.recap,
        recentHoraires: data.staff.horaires,
        assignments: data.staff.assignments,
        exceptions: data.staff.exceptions ?? s.exceptions,
        monthlySalary: data.staff.monthlySalary,
        advancesPaid: data.staff.advancesPaid,
        idNumberMasked: data.staff.idNumberMasked ?? s.idNumberMasked,
        whatsappCardStatus: data.staff.whatsappCardStatus ?? s.whatsappCardStatus,
        startDate: data.staff.startDate ?? s.startDate,
        type: data.staff.type ?? s.type,
      });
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
          startMinute: a.startMinute ?? 0,
          endHour: a.endHour,
          endMinute: a.endMinute ?? 0,
          toleranceBefore: a.toleranceBefore ?? 30,
          toleranceAfter: a.toleranceAfter ?? 30,
        })),
      }),
    });
    const data = await res.json();
    setSavingPlanning(false);
    if (!res.ok) {
      toast.error(data.error ?? "Enregistrement impossible");
      return;
    }
    toast.success("Planning mis à jour — la guérite applique minutes + tolérance.");
    setEditingPlanning(false);
    await load();
    const list = staffList.find((s) => s.id === detail.id);
    if (list) await openDetail(list);
  }

  // ── Point 20 : jour exceptionnel (samedi ponctuel) ──
  const [exceptionForm, setExceptionForm] = useState({ date: "", start: "09:00", end: "18:00" });

  async function ajouterJourExceptionnel() {
    if (!detail) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exceptionForm.date)) {
      toast.error("Choisissez la date du jour exceptionnel.");
      return;
    }
    const [sh, sm] = exceptionForm.start.split(":").map(Number);
    const [eh, em] = exceptionForm.end.split(":").map(Number);
    const res = await fetch(`/api/app/staff/${detail.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        exception: { date: exceptionForm.date, startMin: (sh || 9) * 60 + (sm || 0), endMin: (eh || 18) * 60 + (em || 0) },
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Ajout impossible");
      return;
    }
    toast.success(`Jour exceptionnel enregistré pour le ${exceptionForm.date} — la carte passera ce jour-là.`);
    setExceptionForm({ date: "", start: "09:00", end: "18:00" });
    await load();
    const list = staffList.find((s) => s.id === detail.id);
    if (list) await openDetail(list);
  }

  async function retirerException(date: string) {
    if (!detail) return;
    const res = await fetch(`/api/app/staff/${detail.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ removeExceptionDate: date }),
    });
    if (!res.ok) {
      const data = await res.json();
      toast.error(data.error ?? "Retrait impossible");
      return;
    }
    toast.success(`Jour exceptionnel du ${date} retiré.`);
    await load();
    const list = staffList.find((s) => s.id === detail.id);
    if (list) await openDetail(list);
  }

  // ── Point 21 : enregistrer une avance ──
  const [avance, setAvance] = useState("");

  async function enregistrerAvance() {
    if (!detail) return;
    const montant = Number(avance);
    if (!Number.isFinite(montant) || montant <= 0) {
      toast.error("Montant d'avance invalide.");
      return;
    }
    const res = await fetch(`/api/app/staff/${detail.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ advancesPaid: montant }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Enregistrement impossible");
      return;
    }
    toast.success("Avance enregistrée — déduite du récapitulatif.");
    setAvance("");
    await load();
    const list = staffList.find((s) => s.id === detail.id);
    if (list) await openDetail(list);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter((s) => s.name.toLowerCase().includes(q) || (STAFF_TYPE_LABELS[s.type] ?? "").toLowerCase().includes(q));
  }, [staffList, search]);

  const onSiteCount = staffList.filter((s) => s.onSite && s.active).length;
  const premierEnfant = enfants[0]?.name ?? "l'enfant";

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mon personnel</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {onSiteCount > 0 ? `${onSiteCount} membre${onSiteCount > 1 ? "s" : ""} en service maintenant` : "Suivi automatique par QR à la guérite"}
          </p>
        </div>
        <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setCreateOpen(true)}>
          <Sparkles className="mr-1.5 h-4 w-4" /> Ajouter
        </Button>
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
            Aucun membre du personnel déclaré. Ajoutez votre nounou, femme de ménage, chauffeur… avec photo obligatoire et carte QR envoyée sur son WhatsApp.
          </p>
        </Card>
      )}

      {filtered.map((s) => {
        const planning = s.assignments.map((a) => `${a.daysLabel ?? a.days.map((d) => DAY_LABELS[d]).join(", ")} ${a.fenetreLabel ?? `${a.startHour}h-${a.endHour}h`}`).join(" · ");
        return (
          <Card key={s.id} className={cn(!s.active && "border-amber-200 bg-amber-50/40")}>
            <CardContent className="flex items-start gap-3 p-4">
              <UserAvatar name={s.name} photo={s.photo} color={s.id} className="h-12 w-12 shrink-0" />
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => void openDetail(s)}>
                <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                  {s.name}
                  {s.onSite && s.active && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">En service</span>
                  )}
                  {!s.active && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Accès suspendu</span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {STAFF_TYPE_LABELS[s.type] ?? s.type} · {planning || "aucun planning"}
                </p>
                <p className={cn("mt-1 text-xs font-semibold", s.statutJour.code === "EN_SERVICE" ? "text-emerald-800" : s.statutJour.code === "REPOS" ? "text-stone-500" : "text-stone-700")}>
                  {s.statutJour.label}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Semaine : <b>{weekTotalLabel(s.weekMinutes)}</b> (scans réels)
                  {s.monthlySalary ? ` · Salaire : ${fcfa(s.monthlySalary)}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setQrStaff(s)}>
                  <QrCode className="mr-1 h-3.5 w-3.5" /> QR
                </Button>
                {/* Point 18 : Suspendre l'accès (orange, réversible) — plus de « Pause » */}
                <Button
                  size="sm"
                  variant="outline"
                  className={s.active ? "border-amber-300 text-amber-800 hover:bg-amber-50" : "border-emerald-300 text-emerald-800 hover:bg-emerald-50"}
                  disabled={busyAction === s.id}
                  onClick={() => void suspendre(s)}
                >
                  <XCircle className="mr-1 h-3.5 w-3.5" />
                  {s.active ? "Suspendre l'accès" : "Reprendre"}
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* ── Dialogue de déclaration (point 19) ── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Déclarer un membre du personnel</DialogTitle>
            <DialogDescription>
              Photo obligatoire, WhatsApp obligatoire (la carte QR part automatiquement), logement verrouillé sur le vôtre.
              Son nom est bloqué dans les invitations : il a UNE carte permanente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <UserAvatar name={form.name || "?"} photo={form.photo || null} color="demo" className="h-16 w-16" />
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="st-photo" className="text-xs">
                  Photo du visage (obligatoire — le vigile doit reconnaître la personne)
                </Label>
                <Input
                  id="st-photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadPhoto(f);
                  }}
                />
                {uploading ? <p className="text-xs text-muted-foreground">Envoi de la photo…</p> : null}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-name">Nom complet</Label>
                <Input id="st-name" placeholder="Ex : Marie Sène" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-type">Rôle</Label>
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
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-phone">WhatsApp (obligatoire — carte QR auto)</Label>
                <Input id="st-phone" inputMode="tel" placeholder="+221 77 000 00 00" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-id">N° de pièce d&apos;identité (jamais affiché en entier)</Label>
                <Input id="st-id" placeholder="Ex : 1 9 9 0 1 2 3 4 8 2 1" value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-startdate">Date de début</Label>
                <Input id="st-startdate" type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-salary">Salaire mensuel (optionnel, FCFA)</Label>
                <Input id="st-salary" inputMode="numeric" placeholder="Ex : 60000" value={form.monthlySalary} onChange={(e) => setForm({ ...form, monthlySalary: e.target.value })} />
              </div>
            </div>
            {/* Point 19 : logement pré-rempli et verrouillé sur celui du résident connecté */}
            <div className="space-y-1.5 rounded-xl border border-border bg-stone-50 px-3 py-2.5">
              <p className="text-xs font-semibold text-stone-600">Logement déclaré</p>
              <p className="text-sm font-bold">{primaryLogement?.name ?? "Votre logement"}</p>
              <p className="text-[11px] text-muted-foreground">Verrouillé sur votre logement — seul le syndic déclare du personnel pour un autre logement.</p>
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
                        active ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted",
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
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="st-start">Arrivée autorisée</Label>
                <Input id="st-start" type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-end">Sortie autorisée</Label>
                <Input id="st-end" type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-tol">Tolérance (± minutes)</Label>
                <Input id="st-tol" type="number" min="0" max="120" value={form.tolerance} onChange={(e) => setForm({ ...form, tolerance: e.target.value })} />
                <p className="text-[11px] text-muted-foreground">30 min par défaut : aucune alerte dans la fenêtre.</p>
              </div>
            </div>
            {enfants.length > 0 && form.type === "NOUNOU" ? (
              <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-900">
                Après la déclaration, cochez « Autorisée à récupérer {premierEnfant} à l&apos;école » sur sa fiche —
                synchronisé avec Smart School (un seul profil maison + école).
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button onClick={createStaff} disabled={creating} className="bg-emerald-600 text-white hover:bg-emerald-700">
              {creating ? "Création…" : "Déclarer + envoyer la carte"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── QR personnel ── */}
      <Dialog open={qrStaff !== null} onOpenChange={(open) => !open && setQrStaff(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Carte QR — {qrStaff?.name}</DialogTitle>
            <DialogDescription>
              À imprimer et remettre au membre du personnel. Le lien public /s/{qrStaff?.qrCode} permet de l&apos;afficher sur son téléphone.
            </DialogDescription>
          </DialogHeader>
          {qrStaff && (
            <div className="flex flex-col items-center gap-3">
              <QrImage value={staffQrPayload(qrStaff.qrCode)} size={220} />
              <p className="rounded bg-muted px-2 py-1 font-mono text-xs">{qrStaff.qrCode}</p>
              <p className="text-xs text-muted-foreground">
                Carte WhatsApp : {qrStaff.whatsappCardStatus === "SENT" ? "envoyée ✓" : qrStaff.whatsappCardStatus === "SKIPPED" ? "à partager manuellement" : "—"}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Fiche personnel ── */}
      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2.5">
                  <UserAvatar name={detail.name} photo={detail.photo} color={detail.id} className="h-9 w-9" />
                  {detail.name}
                </DialogTitle>
                <DialogDescription>
                  {STAFF_TYPE_LABELS[detail.type]} ·{" "}
                  {detail.assignments.map((a) => `${a.logementName} (${a.days.map((d) => DAY_LABELS[d]).join(", ")} ${a.fenetreLabel ?? `${a.startHour}h-${a.endHour}h`} ±${a.toleranceBefore ?? 30} min)`).join(" · ")}
                  {detail.idNumberMasked ? ` · Pièce ${detail.idNumberMasked}` : ""}
                  {detail.startDate ? ` · Depuis ${new Date(detail.startDate).toLocaleDateString("fr-FR")}` : ""}
                </DialogDescription>
              </DialogHeader>

              {/* Point 21 : autorisée à récupérer l'enfant à l'école (sync Smart School) */}
              <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2.5">
                <div className="min-w-0 pr-2">
                  <p className="text-sm font-semibold">Autorisée à récupérer {premierEnfant} à l&apos;école</p>
                  <p className="text-[11px] text-muted-foreground">
                    Synchronisé avec la liste des personnes autorisées de Smart School — un seul profil maison + école.
                  </p>
                </div>
                <Switch
                  checked={detail.recupereEnfant}
                  disabled={busyAction === detail.id}
                  onCheckedChange={(v) => void toggleRecupereEnfant(detail, v)}
                  aria-label="Autorisée à récupérer l'enfant à l'école"
                />
              </div>

              {/* Point 21 : récapitulatif de fin de mois */}
              {detail.recap ? (
                <div className="rounded-xl border border-border p-3">
                  <p className="text-sm font-bold">Récapitulatif du mois ({detail.recap.mois})</p>
                  <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <p>Jours travaillés : <b>{detail.recap.joursTravailles}</b></p>
                    <p>Retards : <b className={detail.recap.retards > 0 ? "text-amber-700" : ""}>{detail.recap.retards}</b></p>
                    <p>Absences (jours prévus non venus) : <b className={detail.recap.absences > 0 ? "text-red-700" : ""}>{detail.recap.absences}</b></p>
                    <p>Avances : <b>{fcfa(detail.recap.avances)}</b></p>
                    <p className="col-span-2">
                      Salaire à payer : <b className="text-emerald-800">{detail.recap.salaireAPayer != null ? fcfa(detail.recap.salaireAPayer) : "salaire mensuel non défini"}</b>
                      {detail.recap.salaireBase != null ? ` (base ${fcfa(detail.recap.salaireBase)})` : ""}
                    </p>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Input
                      inputMode="numeric"
                      placeholder="Nouvelle avance (FCFA)"
                      value={avance}
                      onChange={(e) => setAvance(e.target.value)}
                      className="h-9 flex-1"
                    />
                    <Button size="sm" variant="outline" onClick={() => void enregistrerAvance()}>Enregistrer l&apos;avance</Button>
                  </div>
                </div>
              ) : null}

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1 gap-2" onClick={() => {
                  const month = new Date().toISOString().slice(0, 7);
                  window.open(`/api/app/staff/${detail.id}/export?month=${month}`, "_blank");
                }}>
                  <Download className="h-4 w-4" /> Export PDF du mois
                </Button>
                {/* Point 18 : Retirer définitivement (rouge) */}
                <Button variant="outline" className="gap-2 border-red-300 text-red-700 hover:bg-red-50" onClick={() => setRetirer(detail)}>
                  <Trash2 className="h-4 w-4" /> Retirer définitivement
                </Button>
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
                      <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" disabled={savingPlanning} onClick={() => void savePlanning()}>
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
                        <b>{a.logementName}</b> : {a.days.length ? a.days.map((d) => DAY_LABELS[d]).join(", ") : "aucun jour"} ·{" "}
                        {a.fenetreLabel ?? `${a.startHour}h-${a.endHour}h`} · tolérance ±{a.toleranceBefore ?? 30} min
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {planningForm.map((a, idx) => {
                      const startValue = `${String(a.startHour).padStart(2, "0")}:${String(a.startMinute ?? 0).padStart(2, "0")}`;
                      const endValue = `${String(a.endHour).padStart(2, "0")}:${String(a.endMinute ?? 0).padStart(2, "0")}`;
                      return (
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
                                    active ? "border-emerald-600 bg-emerald-600 text-white" : "text-muted-foreground hover:bg-muted",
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
                          <div className="grid grid-cols-3 gap-2">
                            <div className="space-y-1">
                              <Label className="text-xs">Arrivée</Label>
                              <Input
                                type="time"
                                value={startValue}
                                onChange={(e) => {
                                  const [h, m] = e.target.value.split(":").map(Number);
                                  const next = [...planningForm];
                                  next[idx] = { ...a, startHour: h || 0, startMinute: m || 0 };
                                  setPlanningForm(next);
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Sortie</Label>
                              <Input
                                type="time"
                                value={endValue}
                                onChange={(e) => {
                                  const [h, m] = e.target.value.split(":").map(Number);
                                  const next = [...planningForm];
                                  next[idx] = { ...a, endHour: h || 18, endMinute: m || 0 };
                                  setPlanningForm(next);
                                }}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Tolérance (min)</Label>
                              <Input
                                type="number"
                                min="0"
                                max="120"
                                value={a.toleranceBefore ?? 30}
                                onChange={(e) => {
                                  const next = [...planningForm];
                                  next[idx] = { ...a, toleranceBefore: Math.max(0, Math.min(120, Number(e.target.value) || 0)), toleranceAfter: Math.max(0, Math.min(120, Number(e.target.value) || 0)) };
                                  setPlanningForm(next);
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Point 20 : jours exceptionnels */}
              <div className="space-y-2 rounded-xl border border-dashed border-border p-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarPlus className="size-4 text-emerald-700" aria-hidden="true" /> Jour exceptionnel (samedi ponctuel…)
                </p>
                {detail.exceptions.length > 0 ? (
                  <div className="space-y-1">
                    {detail.exceptions.map((e) => (
                      <div key={e.id} className="flex items-center justify-between rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs">
                        <span>
                          <b>{new Date(`${e.date}T00:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</b>
                          {" · "}
                          {Math.floor(e.startMin / 60)}h{String(e.startMin % 60).padStart(2, "0")} — {Math.floor(e.endMin / 60)}h{String(e.endMin % 60).padStart(2, "0")}
                        </span>
                        <button type="button" className="font-semibold text-red-600 hover:text-red-800" onClick={() => void retirerException(e.date)}>
                          Retirer
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Aucun jour exceptionnel — le planning permanent s&apos;applique.</p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <Input type="date" value={exceptionForm.date} onChange={(e) => setExceptionForm({ ...exceptionForm, date: e.target.value })} aria-label="Date du jour exceptionnel" />
                  <Input type="time" value={exceptionForm.start} onChange={(e) => setExceptionForm({ ...exceptionForm, start: e.target.value })} aria-label="Heure de début du jour exceptionnel" />
                  <Input type="time" value={exceptionForm.end} onChange={(e) => setExceptionForm({ ...exceptionForm, end: e.target.value })} aria-label="Heure de fin du jour exceptionnel" />
                </div>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => void ajouterJourExceptionnel()}>
                  <CalendarPlus className="size-3.5" aria-hidden="true" /> Autoriser ce jour ponctuel
                </Button>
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
                            {h.alerte.includes("RETARD") && "Arrivée en retard "}
                            {h.alerte.includes("ARRIVEE_EN_AVANCE") && "Arrivée en avance (tolérée) "}
                            {h.alerte.includes("HORS_HORAIRE") && "Hors horaire"}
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

      {/* ── Point 18 : confirmation « Retirer définitivement » ── */}
      <AlertDialog open={retirer !== null} onOpenChange={(open) => !open && setRetirer(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Retirer {retirer?.name} définitivement ?</AlertDialogTitle>
            <AlertDialogDescription>
              Sa carte QR est révoquée IMMÉDIATEMENT : un ancien employé ne garde jamais un QR actif. L&apos;événement est
              journalisé dans le journal infalsifiable et son historique d&apos;heures est conservé pour la paie. Action définitive.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" onClick={(e) => { e.preventDefault(); void retirerDefinitivement(); }}>
              Retirer définitivement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
