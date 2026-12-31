"use client";

// ─────────────────────────────────────────────────────────────
// Smart Cité — INVITATIONS (écran résident) : Inviter, Événement, Mes invitations.
// • WhatsApp automatique au visiteur (+221) avec lien QR public + code de secours.
// • Règles par type (Livreur 30 min porte, Technicien appel résident, Invité/Famille villa).
// • QR + code de secours à usage unique : 1 entrée + 1 sortie, fenêtre stricte.
// • Événement : Mode A « Lot rapide » (QR non nominatifs) / Mode B « Liste
//   nominative » (coller une liste ou importer Excel/CSV + WhatsApp individuel).
// • Mes invitations : statuts réels (Active / À venir / Utilisée / Expirée /
//   Révoquée / Jamais venu), historique entrée-sortie, Réinviter, Prolonger 1h,
//   Révoquer l'accès (jamais de suppression de l'historique), compteur de lot.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  CalendarDays,
  Car,
  ChevronDown,
  Clock,
  FileSpreadsheet,
  Info,
  Loader2,
  MessageCircle,
  PartyPopper,
  Plus,
  QrCode,
  RotateCcw,
  Timer,
  Trash2,
  UserRoundCheck,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { invitationQrPayload } from "@/lib/qr";
import { buildInvitationWhatsAppMessage, waMeLink } from "@/lib/invitation-messages";
import {
  DELIVERY_WINDOW_MAX_MINUTES,
  INVITATION_TYPE_LABELS,
  INVITATION_TYPE_RULES,
  PERSONNEL_KEYWORDS,
} from "@/lib/constants";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatDateTime, formatTime } from "@/lib/utils";

export type InvitationRow = {
  id: string;
  guestName: string;
  phone: string | null;
  qrCode: string;
  codeSecours: string | null;
  type: string;
  status: string;
  startAt: string;
  endAt: string;
  maxUses: number;
  usedCount: number;
  plate: string | null;
  persons: number;
  vehicleAccess: boolean;
  entryAt: string | null;
  exitAt: string | null;
  batchId: string | null;
  batchLabel: string | null;
  whatsappStatus: string | null;
  whatsappSentAt: string | null;
  note: string | null;
  logementId: string;
  logementName: string;
  residenceName: string;
};

type LogementOption = { id: string; name: string; residenceName: string; isPrimary: boolean };

/** Brouillon de réinvitation : recopie nom, téléphone, type, plaque, note. */
export type ReinviteDraft = {
  guestName: string;
  phone: string;
  type: string;
  plate: string;
  persons: string;
  vehicleAccess: boolean;
  note: string;
};

type Props = { today: string; logements: LogementOption[]; invitations: InvitationRow[] };

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

const TYPE_OPTIONS = [
  { value: "GUEST", label: "Invité" },
  { value: "FAMILLE", label: "Famille" },
  { value: "DELIVERY", label: "Livreur" },
  { value: "ARTISAN", label: "Technicien" },
] as const;

/* ── Statuts affichés (tri + badges) ── */

type StatutInfo = { code: string; label: string; cls: string; order: number };

function statutInvitation(inv: InvitationRow, now: Date): StatutInfo {
  if (inv.status === "REVOKED") return { code: "REVOKED", label: "Révoquée", cls: "bg-red-100 text-red-800 border-red-200", order: 2 };
  if (inv.status === "USED") return { code: "USED", label: "Utilisée", cls: "bg-stone-200 text-stone-700 border-stone-300", order: 1 };
  const endPast = new Date(inv.endAt) < now;
  const startFuture = new Date(inv.startAt) > now;
  // Point 12 : « Jamais venu » n'est PAS un badge — c'est une mention unique
  // dans la ligne d'historique, uniquement pour une expirée avec usage 0/1.
  if (endPast) return { code: "EXPIRED", label: "Expirée", cls: "bg-amber-100 text-amber-800 border-amber-200", order: 1 };
  if (startFuture) return { code: "A_VENIR", label: "À venir", cls: "bg-blue-100 text-blue-800 border-blue-200", order: 0 };
  return { code: "ACTIVE", label: "Active", cls: "bg-emerald-100 text-emerald-800 border-emerald-200", order: 0 };
}

/** Historique réel d'une invitation, issu des scans de guérite.
 *  Point 12 : une Utilisée 1/1 affiche les heures réelles d'entrée ET de sortie,
 *  JAMAIS « N'est jamais venu ». La mention « Jamais venu » apparaît une seule
 *  fois — expirée avec usage 0/1 — et jamais en badge ni en ligne rouge. */
function historiqueLigne(inv: InvitationRow): { text: string; cls: string } {
  const heure = (iso: string) => formatTime(iso);
  if (inv.exitAt && inv.entryAt) return { text: `Entré à ${heure(inv.entryAt)} · Sorti à ${heure(inv.exitAt)}`, cls: "text-emerald-800" };
  if (inv.exitAt) return { text: `Sorti à ${heure(inv.exitAt)}`, cls: "text-emerald-800" };
  if (inv.entryAt) return { text: `Entré à ${heure(inv.entryAt)} — pas encore sorti`, cls: "text-emerald-800" };
  const now = new Date();
  if (inv.status === "REVOKED") return { text: "Révoquée avant son arrivée — QR refusé à la guérite", cls: "text-stone-500" };
  const endPast = new Date(inv.endAt) < now;
  if (endPast && (inv.usedCount ?? 0) === 0) return { text: "Jamais venu — invitation expirée sans passage", cls: "text-stone-500" };
  if (endPast) return { text: "Expirée sans sortie enregistrée", cls: "text-stone-500" };
  if (new Date(inv.startAt) > now) return { text: "Pas encore arrivé (à venir)", cls: "text-stone-500" };
  return { text: "Pas encore arrivé", cls: "text-stone-500" };
}

/** Détection « personne régulière » : oriente vers Mon personnel (point 14). */
function estPersonnelRegulier(nom: string, note: string): boolean {
  const hay = `${nom} ${note}`.toLowerCase();
  return PERSONNEL_KEYWORDS.some((k) => hay.includes(k));
}

export default function InviteClient({ today, logements, invitations: initial }: Props) {
  const [tab, setTab] = useState("create");
  const [invitations, setInvitations] = useState<InvitationRow[]>(initial);
  const [reinviteDraft, setReinviteDraft] = useState<ReinviteDraft | null>(null);
  // Dialogue WhatsApp rendu AU-DESSUS des onglets : il survit au changement d'onglet.
  const [createdInfo, setCreatedInfo] = useState<CreatedInfo | null>(null);

  // Rafraîchissement léger toutes les 20 s : compteurs d'arrivés des lots « en direct ».
  useEffect(() => {
    if (tab !== "list") return;
    const t = window.setInterval(async () => {
      try {
        const res = await fetch("/api/app/invitations", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { invitations?: InvitationRow[] };
        if (data.invitations) setInvitations(data.invitations);
      } catch {
        // réseau indisponible : on garde les données actuelles
      }
    }, 20_000);
    return () => window.clearInterval(t);
  }, [tab]);

  function refresh() {
    void fetch("/api/app/invitations", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { invitations?: InvitationRow[] } | null) => {
        if (data?.invitations) setInvitations(data.invitations);
      })
      .catch(() => undefined);
  }

  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onValueChange={setTab}>
        {/* Point 7 : UNE SEULE barre d'onglets compacte — plus de double rangée
            d'onglets en haut de l'écran. */}
        <TabsList className="grid h-10 w-full grid-cols-3">
          <TabsTrigger value="create" className="gap-1 px-1 text-xs sm:gap-1.5 sm:text-sm">
            <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" /> Inviter
          </TabsTrigger>
          <TabsTrigger value="list" className="gap-1 px-1 text-xs sm:gap-1.5 sm:text-sm">
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            Mes invitations
            <span className="ml-0.5 rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">
              {invitations.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="event" className="gap-1 px-1 text-xs sm:gap-1.5 sm:text-sm">
            <PartyPopper className="h-4 w-4 shrink-0" aria-hidden="true" /> Événement
          </TabsTrigger>
        </TabsList>

        <TabsContent value="create" className="mt-4">
          <SingleInviteForm
            today={today}
            logements={logements}
            draft={reinviteDraft}
            onCreated={(info) => {
              setReinviteDraft(null);
              if (info) setCreatedInfo(info);
              setTab("list");
              refresh();
            }}
          />
        </TabsContent>
        <TabsContent value="list" className="mt-4">
          <InvitationList
            invitations={invitations}
            onReinviter={(draft) => {
              setReinviteDraft(draft);
              setTab("create");
            }}
            onChanged={refresh}
          />
        </TabsContent>
        <TabsContent value="event" className="mt-4">
          <EventForm
            today={today}
            logements={logements}
            onCreated={(info) => {
              if (info) setCreatedInfo(info);
              setTab("list");
              refresh();
            }}
          />
        </TabsContent>
      </Tabs>

      {/* Message WhatsApp du visiteur — affiché même après bascule sur Mes invitations */}
      <WhatsAppSentDialog info={createdInfo} onClose={() => setCreatedInfo(null)} />
    </div>
  );
}

/* ── Sélecteur de logement (uniquement si plusieurs rattachements) ── */

function LogementSelect({
  logements,
  value,
  onChange,
}: {
  logements: LogementOption[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (logements.length <= 1) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <Label>Logement concerné</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {logements.map((l) => (
            <SelectItem key={l.id} value={l.id}>
              {l.name} · {l.residenceName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/* ── Dialogue « invitation créée » ──
 * Point 8 : AVEC numéro → le message WhatsApp envoyé est rappelé.
 * SANS numéro → le QR + le code de secours s'affichent EN PLEIN ÉCRAN avec un
 * bouton Partager (partage natif, sinon WhatsApp puis copie). */

export type CreatedInfo = {
  guestName: string;
  message: string;
  status: string; // SENT | FAILED | SKIPPED | NONE
  waMe: string | null;
  qrCode: string;
  codeSecours: string | null;
};

function WhatsAppSentDialog({ info, onClose }: { info: CreatedInfo | null; onClose: () => void }) {
  const [shared, setShared] = useState(false);
  const sansNumero = info?.status === "NONE";

  async function partager() {
    if (!info) return;
    const message =
      info.message ||
      `Vous êtes invité(e) chez nous. Présentez ce QR à la guérite${info.codeSecours ? ` — code de secours : ${info.codeSecours}` : ""}.`;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: `Invitation — ${info.guestName}`, text: message });
        setShared(true);
        return;
      } catch {
        // annulé ou non supporté → fallback wa.me ci-dessous
      }
    }
    const lien = info.waMe ?? `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(lien, "_blank", "noopener,noreferrer");
    setShared(true);
  }

  if (sansNumero && info) {
    return (
      <Dialog open={Boolean(info)} onOpenChange={(open) => (open ? undefined : onClose())}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="size-4 text-emerald-700" aria-hidden="true" />
              QR à partager — {info.guestName}
            </DialogTitle>
            <DialogDescription>
              Pas de numéro WhatsApp : montrez ce QR à l&apos;écran du visiteur, imprimez-le ou partagez-le — il
              scanne à la guérite.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-2xl border border-border bg-white p-4">
              <QrImage value={invitationQrPayload(info.qrCode)} size={200} />
            </div>
            <p className="font-mono text-sm font-bold tracking-wider text-emerald-800">{info.qrCode}</p>
            {info.codeSecours ? (
              <p className="text-center text-xs text-muted-foreground">
                Code de secours (sans smartphone) :{" "}
                <span className="font-mono text-sm font-bold tracking-widest text-emerald-900">{info.codeSecours}</span>
              </p>
            ) : null}
            <div className="flex w-full flex-wrap gap-2">
              <Button className="flex-1 gap-1.5" onClick={() => void partager()}>
                <MessageCircle className="size-4" aria-hidden="true" /> Partager
              </Button>
              <Button variant="outline" className="flex-1" onClick={onClose}>
                Fermer
              </Button>
            </div>
            {shared ? <p className="text-xs font-semibold text-emerald-700">Partagé ✓</p> : null}
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={Boolean(info)} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="size-4 text-emerald-700" aria-hidden="true" />
            Invitation créée — {info?.guestName}
          </DialogTitle>
          <DialogDescription>
            {info?.status === "SENT"
              ? "Le message WhatsApp a été envoyé au visiteur."
              : info?.status === "SKIPPED" || info?.status === "FAILED"
                ? "Envoi WhatsApp automatique indisponible sur ce serveur — partagez manuellement (message prérempli ci-dessous)."
                : "Pas de numéro WhatsApp — partagez le QR et le code de secours manuellement."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="whitespace-pre-wrap rounded-xl bg-emerald-50 p-3 text-sm text-stone-800 ring-1 ring-emerald-100">{info?.message}</p>
          {info?.codeSecours ? (
            <p className="text-center text-xs text-muted-foreground">
              Code de secours du visiteur :{" "}
              <span className="font-mono text-sm font-bold tracking-widest text-emerald-900">{info.codeSecours}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {info?.waMe ? (
              <Button asChild className="flex-1 gap-1.5">
                <a href={info.waMe} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" aria-hidden="true" /> Ouvrir WhatsApp
                </a>
              </Button>
            ) : null}
            <Button variant="outline" className="flex-1" onClick={onClose}>
              Fermer
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Formulaire d'invitation simple ── */

function SingleInviteForm({
  today,
  logements,
  draft,
  onCreated,
}: {
  today: string;
  logements: LogementOption[];
  draft: ReinviteDraft | null;
  onCreated: (info: CreatedInfo | null) => void;
}) {
  const [type, setType] = useState<string>(draft?.type ?? "GUEST");
  const [logementId, setLogementId] = useState(logements[0]?.id ?? "");
  const [guestName, setGuestName] = useState(draft?.guestName ?? "");
  const [phone, setPhone] = useState(draft?.phone ?? "");
  const [date, setDate] = useState(today);
  const [timeStart, setTimeStart] = useState("18:00");
  const [timeEnd, setTimeEnd] = useState("22:00");
  const [plate, setPlate] = useState(draft?.plate ?? "");
  const [persons, setPersons] = useState(draft?.persons ?? "1");
  const [vehicleAccess, setVehicleAccess] = useState(draft?.vehicleAccess ?? false);
  const [note, setNote] = useState(draft?.note ?? "");
  const [loading, setLoading] = useState(false);

  const isDelivery = type === "DELIVERY";
  const suggestionPersonnel = estPersonnelRegulier(guestName, note);
  // Point 8 : le libellé du bouton s'adapte au canal d'envoi.
  const aNumeroWhatsApp = phone.trim().replace(/\D/g, "").length >= 7;

  async function submit() {
    if (!logementId) {
      toast.error("Choisissez un logement.");
      return;
    }
    if (!isDelivery && guestName.trim().length < 2) {
      toast.error("Indiquez le nom de l'invité.");
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = {
        type,
        logementId,
        phone: phone.trim() || undefined,
        plate: plate.trim() || undefined,
        persons: Number(persons) || 1,
        vehicleAccess,
        note: note.trim() || undefined,
      };
      if (isDelivery) {
        payload.guestName = guestName.trim() || "Livreur";
        // Fenêtre personnalisée optionnelle (30 min max) ; sinon QR instantané 15 min.
        if (date && timeStart && timeEnd) {
          payload.date = date;
          payload.timeStart = timeStart;
          payload.timeEnd = timeEnd;
        }
      } else {
        payload.guestName = guestName.trim();
        payload.date = date;
        payload.timeStart = timeStart;
        payload.timeEnd = timeEnd;
      }
      const data = await callApi("/api/app/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const inv = (data.invitations as { guestName: string; qrCode: string; codeSecours: string | null }[] | undefined)?.[0];
      toast.success(isDelivery ? "QR livreur généré — fenêtre de 30 minutes maximum." : `QR créé pour ${inv?.guestName ?? "l'invité"}.`);
      setGuestName("");
      setPhone("");
      setPlate("");
      setNote("");
      setPersons("1");
      setVehicleAccess(false);
      onCreated({
        guestName: inv?.guestName ?? guestName,
        message: String(data.whatsappMessage ?? ""),
        status: String(data.whatsappStatus ?? "NONE"),
        waMe: (data.waMe as string | null) ?? null,
        qrCode: inv?.qrCode ?? "",
        codeSecours: inv?.codeSecours ?? null,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1.5">
          <Label>Type de visiteur</Label>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPE_OPTIONS.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Règle du type sélectionné, appliquée automatiquement côté serveur */}
          <p className="rounded-lg bg-stone-100 px-3 py-2 text-xs font-medium text-stone-700">
            <Info className="mr-1 inline size-3.5 text-stone-500" aria-hidden="true" />
            {INVITATION_TYPE_RULES[type] ?? ""}
          </p>
        </div>

        {/* Suggestion « personnel régulier » : ne pas confondre avec un invité ponctuel */}
        {suggestionPersonnel ? (
          <Alert className="border-violet-300 bg-violet-50 text-violet-900">
            <UserRoundCheck className="h-4 w-4" aria-hidden="true" />
            <AlertDescription className="text-sm">
              Cette personne vient régulièrement ? <span className="font-semibold">N&apos;en faites pas une invitation ponctuelle</span> —
              ajoutez-la dans <a href="/app/staff" className="font-bold underline underline-offset-2">Mon personnel</a> avec une carte QR
              permanente, ses jours et horaires autorisés.
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="invite-name">Nom du visiteur</Label>
          <Input
            id="invite-name"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder={type === "ARTISAN" ? "Ex. Modou Fall (plombier)" : "Ex. Aïssatou Ba"}
          />
        </div>

        {/* Téléphone WhatsApp du visiteur — envoi automatique à la création */}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="invite-phone" className="flex items-center gap-1.5">
            <MessageCircle className="size-3.5" aria-hidden="true" /> Téléphone WhatsApp du visiteur (optionnel)
          </Label>
          <Input
            id="invite-phone"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+221 77 123 45 67"
          />
          <p className="text-[11px] text-muted-foreground">
            Avec un numéro, SmartOne envoie automatiquement l&apos;invitation : QR + code de secours. Indicatif +221 par défaut.
          </p>
        </div>

        {!isDelivery ? (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-date" className="flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Date de visite
              </Label>
              <Input id="invite-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-start">Heure d&apos;arrivée</Label>
                <Input id="invite-start" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-end">Heure de fin</Label>
                <Input id="invite-end" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
              </div>
            </div>
          </>
        ) : (
          <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-muted-foreground">
            Sans fenêtre saisie, le QR livreur est instantané (15 minutes). Vous pouvez aussi définir une fenêtre ci-dessous — 30 minutes maximum.
          </p>
        )}
        {isDelivery ? (
          <div className="grid grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="d-date">Date</Label>
              <Input id="d-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="d-start">Début</Label>
              <Input id="d-start" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="d-end">Fin</Label>
              <Input id="d-end" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
            </div>
          </div>
        ) : null}

        {/* Champs optionnels affichés au vigile au scan */}
        {/* Point 9 : une plaque saisie active l'accès véhicule automatiquement */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-plate" className="flex items-center gap-1.5">
              <Car className="size-3.5" aria-hidden="true" /> Plaque d&apos;immatriculation (optionnel)
            </Label>
            <Input
              id="invite-plate"
              value={plate}
              onChange={(e) => {
                const valeur = e.target.value;
                setPlate(valeur);
                if (valeur.trim()) setVehicleAccess(true); // plaque saisie → véhicule activé
              }}
              placeholder="DK-1234-AB"
              autoCapitalize="characters"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="invite-persons">Nombre de personnes</Label>
            <Input id="invite-persons" type="number" min={1} max={50} value={persons} onChange={(e) => setPersons(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Car className="size-4 text-stone-500" aria-hidden="true" /> Accès véhicule
            </p>
            <p className="text-xs text-muted-foreground">
              Le véhicule du visiteur peut entrer dans la résidence.
              {vehicleAccess && !plate.trim() ? " Sans plaque saisie, le vigile verra « Plaque à vérifier à l'entrée »." : ""}
            </p>
          </div>
          <Switch checked={vehicleAccess} onCheckedChange={setVehicleAccess} aria-label="Accès véhicule" />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="invite-note">Note pour le vigile (optionnel)</Label>
          <Input
            id="invite-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex. apporte le gâteau d'anniversaire,.box №…"
          />
        </div>

        <LogementSelect logements={logements} value={logementId} onChange={setLogementId} />

        <Button onClick={submit} disabled={loading} className="min-h-[44px] gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isDelivery
            ? "Générer QR livreur"
            : aNumeroWhatsApp
              ? "Créer le QR + envoyer sur WhatsApp"
              : "Créer le QR à partager"}
        </Button>
      </CardContent>
    </Card>
  );
}

/* ── Formulaire événement (lot de QR) : Mode A rapide / Mode B nominatif ── */

type GuestLine = { name: string; phone: string };

function parseListeTexte(text: string): GuestLine[] {
  const out: GuestLine[] = [];
  for (const lineRaw of text.split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line) continue;
    if (/^(nom|name|invit)/i.test(line) && !/\d{6,}/.test(line)) continue; // ligne d'en-tête
    // Formats acceptés : « Nom, 77 123 45 67 » · « Nom; +221... » · « Nom | téléphone » · « Nom »
    const parts = line.split(/[,;|\t]+/).map((p) => p.trim()).filter(Boolean);
    const name = parts[0] ?? "";
    if (name.length < 2) continue;
    const phoneCandidate = parts.slice(1).find((p) => p.replace(/\D/g, "").length >= 7) ?? "";
    out.push({ name, phone: phoneCandidate });
  }
  return out;
}

async function parseFichier(fichier: File): Promise<GuestLine[]> {
  if (/\.(csv|txt)$/i.test(fichier.name)) {
    const text = await fichier.text();
    return parseListeTexte(text);
  }
  // Excel (.xlsx) via SheetJS chargé dynamiquement (uniquement sur cet écran).
  const XLSX = await import("xlsx");
  const buffer = await fichier.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]!];
  if (!ws) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false });
  const out: GuestLine[] = [];
  for (const row of rows) {
    const cells = (row as unknown[]).map((c) => (c == null ? "" : String(c).trim()));
    if (cells.every((c) => !c)) continue;
    if (cells.some((c) => /^(nom|name)/i.test(c)) && !cells.some((c) => /\d{6,}/.test(c.replace(/\s/g, "")))) continue;
    const phoneCell = cells.find((c) => c.replace(/\D/g, "").length >= 7) ?? "";
    const nameCell = cells.find((c) => c && c !== phoneCell && c.length >= 2) ?? "";
    if (nameCell.length < 2) continue;
    out.push({ name: nameCell, phone: phoneCell });
  }
  return out;
}

function EventForm({
  today,
  logements,
  onCreated,
}: {
  today: string;
  logements: LogementOption[];
  onCreated: (info: CreatedInfo | null) => void;
}) {
  const [mode, setMode] = useState<"A" | "B">("A");
  const [prefix, setPrefix] = useState("Invité");
  const [count, setCount] = useState("10");
  const [vehicles, setVehicles] = useState("0");
  const [date, setDate] = useState(today);
  const [timeStart, setTimeStart] = useState("15:00");
  const [timeEnd, setTimeEnd] = useState("21:00");
  const [logementId, setLogementId] = useState(logements[0]?.id ?? "");
  const [liste, setListe] = useState<GuestLine[]>([]);
  const [texte, setTexte] = useState("");
  const [loading, setLoading] = useState(false);

  function importerListeTexte() {
    const parsed = parseListeTexte(texte);
    if (parsed.length === 0) {
      toast.error("Aucun nom détecté — écrivez une ligne par invité : « Nom, 77 123 45 67 ».");
      return;
    }
    setListe((prev) => [...prev, ...parsed]);
    setTexte("");
    toast.success(`${parsed.length} invité(s) ajouté(s) à la liste.`);
  }

  async function importerFichier(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    try {
      const parsed = await parseFichier(f);
      if (parsed.length === 0) {
        toast.error("Aucun invité détecté dans ce fichier (colonnes attendues : nom, téléphone).");
        return;
      }
      setListe((prev) => [...prev, ...parsed]);
      toast.success(`${parsed.length} invité(s) importé(s) depuis ${f.name}.`);
    } catch {
      toast.error("Import impossible — utilisez un fichier Excel (.xlsx) ou CSV avec une colonne de noms.");
    }
  }

  async function submit() {
    if (!logementId) {
      toast.error("Choisissez un logement.");
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = { batch: true, mode, date, timeStart, timeEnd, logementId };
      if (mode === "A") {
        const parsed = Number.parseInt(count, 10);
        if (!Number.isFinite(parsed) || parsed < 2 || parsed > 50) {
          toast.error("Choisissez un nombre d'invités entre 2 et 50.");
          setLoading(false);
          return;
        }
        payload.batchCount = parsed;
        payload.prefix = prefix.trim() || "Invité";
        payload.vehicles = Number(vehicles) || 0;
      } else {
        if (liste.length === 0) {
          toast.error("Liste nominative vide — collez une liste ou importez un fichier.");
          setLoading(false);
          return;
        }
        payload.guests = liste;
      }
      const data = await callApi("/api/app/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const nb = (data.invitations as unknown[] | undefined)?.length ?? 0;
      const firstWa = (data.whatsappResults as { message: string }[] | undefined)?.[0]?.message ?? "";
      toast.success(
        mode === "A"
          ? `${nb} QR non nominatifs créés pour votre événement.`
          : `${nb} QR nominatifs créés — messages WhatsApp ${String(data.whatsappStatus ?? "") === "SENT" ? "envoyés" : "préparés"}.`,
      );
      if (data.syndicAlerte) {
        toast.warning("Événement à gros effectif : le syndic a été prévenu automatiquement.");
      }
      if (firstWa) {
        onCreated({
          guestName: (data.invitations as { guestName: string }[] | undefined)?.[0]?.guestName ?? "",
          message: firstWa,
          status: (data.whatsappResults as { status: string }[] | undefined)?.[0]?.status ?? "NONE",
          waMe: (data.whatsappResults as { waMe: string | null }[] | undefined)?.[0]?.waMe ?? null,
          qrCode: (data.invitations as { qrCode: string }[] | undefined)?.[0]?.qrCode ?? "",
          codeSecours: (data.invitations as { codeSecours: string | null }[] | undefined)?.[0]?.codeSecours ?? null,
        });
      } else {
        onCreated(null);
      }
      setListe([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création du lot impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <Alert className="border-emerald-200 bg-emerald-50 text-emerald-900">
          <PartyPopper className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>
            Un lot de QR pour un anniversaire, un dîner ou une cérémonie — avec compteur d&apos;arrivés en direct.
            Au-delà du seuil de la résidence, le syndic est prévenu automatiquement.
          </AlertDescription>
        </Alert>

        {/* Deux modes honnêtes : rapide non nominatif OU liste nominative */}
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Mode du lot">
          <button
            type="button"
            onClick={() => setMode("A")}
            aria-pressed={mode === "A"}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors",
              mode === "A" ? "border-emerald-600 bg-emerald-50" : "border-border bg-card hover:bg-muted"
            )}
          >
            <span className="flex items-center gap-1.5 text-sm font-bold">
              <QrCode className="size-4" aria-hidden="true" /> Mode A — Lot rapide
            </span>
            <span className="text-xs text-muted-foreground">
              QR « Invité 1, Invité 2… » <span className="font-semibold text-stone-700">non nominatifs</span>, prêt en 10 secondes.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode("B")}
            aria-pressed={mode === "B"}
            className={cn(
              "flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors",
              mode === "B" ? "border-emerald-600 bg-emerald-50" : "border-border bg-card hover:bg-muted"
            )}
          >
            <span className="flex items-center gap-1.5 text-sm font-bold">
              <Users className="size-4" aria-hidden="true" /> Mode B — Liste nominative
            </span>
            <span className="text-xs text-muted-foreground">
              Collez vos invités ou importez un Excel : un QR personnel + WhatsApp pour chacun.
            </span>
          </button>
        </div>

        {mode === "A" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-prefix">Préfixe des noms</Label>
              <Input id="event-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Ex. « Invité » → Invité 1, Invité 2… (QR non nominatifs).</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-count">Nombre d&apos;invités (2–50)</Label>
              <Input id="event-count" type="number" min={2} max={50} value={count} onChange={(e) => setCount(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-vehicles">Véhicules prévus (optionnel)</Label>
              <Input id="event-vehicles" type="number" min={0} max={50} value={vehicles} onChange={(e) => setVehicles(e.target.value)} />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-liste">Coller la liste (une ligne par invité : « Nom, 77 123 45 67 »)</Label>
              <Textarea
                id="event-liste"
                rows={4}
                value={texte}
                onChange={(e) => setTexte(e.target.value)}
                placeholder={"Aïssatou Ba, 77 123 45 67\nMoussa Diop, 76 555 22 11\nFatou Ndiaye"}
              />
              <Button type="button" variant="outline" className="gap-1.5" onClick={importerListeTexte}>
                <Plus className="size-4" aria-hidden="true" /> Ajouter ces invités
              </Button>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-file" className="flex items-center gap-1.5">
                <FileSpreadsheet className="size-4" aria-hidden="true" /> Ou importer un fichier Excel / CSV
              </Label>
              <Input
                id="event-file"
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                onChange={(e) => void importerFichier(e.target.files)}
              />
              <p className="text-[11px] text-muted-foreground">
                Une colonne de noms (+ téléphone si disponible). Chaque invité reçoit son QR par WhatsApp.
              </p>
            </div>
            {liste.length > 0 ? (
              <div className="space-y-1.5">
                <Label>
                  {liste.length} invité(s) dans la liste
                </Label>
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-border p-2">
                  {liste.map((g, i) => (
                    <div key={`${g.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-stone-50 px-2.5 py-1.5">
                      <span className="min-w-0 truncate text-sm font-medium">{g.name}</span>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-muted-foreground">{g.phone || "sans WhatsApp"}</span>
                        <button
                          type="button"
                          aria-label={`Retirer ${g.name}`}
                          className="text-red-500 hover:text-red-700"
                          onClick={() => setListe((prev) => prev.filter((_, j) => j !== i))}
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="event-date" className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Date de l&apos;événement
          </Label>
          <Input id="event-date" type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-start">Heure d&apos;ouverture</Label>
            <Input id="event-start" type="time" value={timeStart} onChange={(e) => setTimeStart(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-end">Heure de fin</Label>
            <Input id="event-end" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
          </div>
        </div>
        <LogementSelect logements={logements} value={logementId} onChange={setLogementId} />
        <Button onClick={submit} disabled={loading} className="min-h-[44px] gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {mode === "A" ? "Créer le lot rapide" : "Créer le lot nominatif + WhatsApp"}
        </Button>
      </CardContent>
    </Card>
  );
}

/* ── Liste des invitations : actives → à venir → historique, lots regroupés ── */

function InvitationList({
  invitations,
  onReinviter,
  onChanged,
}: {
  invitations: InvitationRow[];
  onReinviter: (draft: ReinviteDraft) => void;
  onChanged: () => void;
}) {
  const now = useMemo(() => new Date(), []);
  const sorted = useMemo(() => {
    const weight = (inv: InvitationRow) => statutInvitation(inv, now).order;
    return [...invitations].sort((a, b) => {
      const w = weight(a) - weight(b);
      if (w !== 0) return w;
      // Actives d'abord par fin la plus proche, historique par fin la plus récente.
      if (weight(a) === 0) return new Date(a.endAt).getTime() - new Date(b.endAt).getTime();
      return new Date(b.endAt).getTime() - new Date(a.endAt).getTime();
    });
  }, [invitations, now]);

  if (invitations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <QrCode className="h-8 w-8 text-stone-400" aria-hidden="true" />
        <p className="text-sm font-semibold">Aucune invitation pour le moment</p>
        <p className="text-xs text-muted-foreground">Créez votre premier QR d&apos;accès depuis l&apos;onglet « Inviter ».</p>
      </div>
    );
  }

  // Regroupe les lots d'événement (batchId) ; le reste = invitations unitaires.
  const batchIds = [...new Set(sorted.filter((i) => i.batchId).map((i) => i.batchId!))];
  const unitaires = sorted.filter((i) => !i.batchId);

  return (
    <div className="flex flex-col gap-3">
      {batchIds.map((batchId) => (
        <LotCard key={batchId} batchId={batchId} invitations={sorted.filter((i) => i.batchId === batchId)} onChanged={onChanged} />
      ))}
      {unitaires.map((inv) => (
        <InvitationCard key={inv.id} inv={inv} onReinviter={onReinviter} onChanged={onChanged} />
      ))}
    </div>
  );
}

/* ── Carte d'un lot d'événement : compteur en direct + actions de lot ── */

function LotCard({
  batchId,
  invitations,
  onChanged,
}: {
  batchId: string;
  invitations: InvitationRow[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showExtend, setShowExtend] = useState(false);
  const first = invitations[0]!;
  const now = new Date();
  const arrived = invitations.filter((i) => i.entryAt).length;
  const total = invitations.length;
  const actifs = invitations.filter((i) => i.status === "ACTIVE").length;
  const nonNominatif = invitations.some((i) => /non nominatif/i.test(i.note ?? ""));

  async function actionLot(body: Record<string, unknown>, successMsg: string) {
    setBusy(String(body.action));
    try {
      await callApi("/api/app/invitations/batch", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, ...body }),
      });
      toast.success(successMsg);
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action impossible.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="border-emerald-200 bg-emerald-50/40">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-bold">
              <PartyPopper className="size-4 text-emerald-700" aria-hidden="true" />
              {first.batchLabel ?? "Lot d'événement"}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {first.residenceName} · {first.logementName} · {formatDateTime(first.startAt)} → {formatTime(first.endAt)}
            </p>
          </div>
          <Badge nonNominatif={nonNominatif} />
        </div>

        {/* Compteur en direct de l'événement */}
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 py-2.5">
          <div>
            <p className="text-lg font-extrabold text-emerald-800">
              {arrived} / {total} invités arrivés
            </p>
            <p className="text-[11px] text-muted-foreground">{actifs} QR encore actif(s) · actualisé automatiquement</p>
          </div>
          <Users className="size-8 text-emerald-600" aria-hidden="true" />
        </div>
        {arrived > 0 ? (
          <ul className="space-y-1">
            {invitations
              .filter((i) => i.entryAt)
              .sort((a, b) => new Date(a.entryAt!).getTime() - new Date(b.entryAt!).getTime())
              .map((i) => (
                <li key={i.id} className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs">
                  <span className="font-medium text-stone-800">{i.guestName}</span>
                  <span className="text-emerald-700">
                    Entré à {formatTime(i.entryAt!)} {i.exitAt ? `· sorti à ${formatTime(i.exitAt)}` : ""}
                  </span>
                </li>
              ))}
          </ul>
        ) : null}

        {/* Actions sur le lot actif */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 border-amber-300 text-amber-800 hover:bg-accent"
            disabled={busy !== null || actifs === 0}
            onClick={() => setShowExtend(true)}
          >
            <Timer className="size-4" aria-hidden="true" />
            {busy === "extend" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Prolonger la fin
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5" disabled={busy !== null} onClick={() => setShowAdd(true)}>
            <Plus className="size-4" aria-hidden="true" /> Ajouter des invités
          </Button>
          {new Date(first.endAt) > now && actifs > 0 ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5 border-red-300 text-red-700 hover:bg-red-50">
                  {busy === "revoke_all" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Ban className="size-4" aria-hidden="true" />}
                  Révoquer tout le lot
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-md">
                <AlertDialogHeader>
                  <AlertDialogTitle>Révoquer les {actifs} QR actifs du lot ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Tous les QR non utilisés de ce lot seront refusés à la guérite. Les entrées déjà enregistrées restent dans le journal.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-red-600 text-white hover:bg-red-700"
                    onClick={(e) => {
                      e.preventDefault();
                      void actionLot({ action: "revoke_all" }, "Lot révoqué — tous les QR actifs sont refusés.");
                    }}
                  >
                    Révoquer tout
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setOpen((v) => !v)}>
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden="true" />
            {open ? "Masquer les QR" : `Voir les ${total} QR`}
          </Button>
        </div>

        {open ? (
          <div className="space-y-2">
            {invitations.map((inv) => (
              <InvitationCard key={inv.id} inv={inv} inLot onChanged={onChanged} />
            ))}
          </div>
        ) : null}

        {/* Ajouter des invités au lot (Mode A count ou Mode B liste) */}
        <LotAddDialog
          open={showAdd}
          onOpenChange={setShowAdd}
          busy={busy === "add"}
          onSubmit={async (payload) => {
            setBusy("add");
            try {
              await callApi("/api/app/invitations/batch", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ batchId, action: "add", ...payload }),
              });
              toast.success("Invités ajoutés au lot.");
              setShowAdd(false);
              setOpen(true);
              onChanged();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Ajout impossible.");
            } finally {
              setBusy(null);
            }
          }}
        />

        {/* Prolonger l'heure de fin (saisie libre) */}
        <Dialog open={showExtend} onOpenChange={setShowExtend}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Prolonger l&apos;heure de fin</DialogTitle>
              <DialogDescription>Les QR du lot restent valables jusqu&apos;à la nouvelle heure — aucun QR recréé.</DialogDescription>
            </DialogHeader>
            <ExtendForm
              onSubmit={async (timeEnd) => {
                setShowExtend(false);
                await actionLot({ action: "extend", timeEnd }, "Heure de fin du lot prolongée.");
              }}
            />
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

/** Le bouton « Prolonger la fin » ouvre la saisie ; formulaire séparé pour l'état local. */
function ExtendForm({ onSubmit }: { onSubmit: (timeEnd: string) => Promise<void> }) {
  const [timeEnd, setTimeEnd] = useState("23:59");
  const [loading, setLoading] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="extend-time">Nouvelle heure de fin</Label>
        <Input id="extend-time" type="time" value={timeEnd} onChange={(e) => setTimeEnd(e.target.value)} />
      </div>
      <Button
        className="w-full"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          await onSubmit(timeEnd);
          setLoading(false);
        }}
      >
        {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
        Prolonger jusqu&apos;à {timeEnd}
      </Button>
    </div>
  );
}

/** Dialogue « Ajouter des invités » : Mode A (nombre) ou Mode B (liste collée). */
function LotAddDialog({
  open,
  onOpenChange,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  busy: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [mode, setMode] = useState<"A" | "B">("A");
  const [count, setCount] = useState("5");
  const [prefix, setPrefix] = useState("Invité");
  const [texte, setTexte] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter des invités au lot</DialogTitle>
          <DialogDescription>Même fenêtre horaire, mêmes QR — ils apparaissent dans le compteur.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode("A")}
              aria-pressed={mode === "A"}
              className={cn(
                "rounded-lg border px-3 py-2 text-xs font-semibold",
                mode === "A" ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-border"
              )}
            >
              Mode A — rapides
            </button>
            <button
              type="button"
              onClick={() => setMode("B")}
              aria-pressed={mode === "B"}
              className={cn(
                "rounded-lg border px-3 py-2 text-xs font-semibold",
                mode === "B" ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-border"
              )}
            >
              Mode B — nominatifs
            </button>
          </div>
          {mode === "A" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-prefix">Préfixe</Label>
                <Input id="add-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="add-count">Nombre</Label>
                <Input id="add-count" type="number" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} />
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="add-liste">Liste (une ligne par invité)</Label>
              <Textarea id="add-liste" rows={4} value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={"Aminata Sow, 77 000 11 22"} />
            </div>
          )}
          <Button
            className="w-full"
            disabled={busy}
            onClick={async () => {
              const payload =
                mode === "A"
                  ? { mode: "A", batchCount: Number(count) || 0, prefix: prefix.trim() }
                  : { mode: "B", guests: parseListeTexte(texte) };
              await onSubmit(payload);
              setTexte("");
            }}
          >
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : <Plus className="mr-1.5 size-4" aria-hidden="true" />}
            Ajouter au lot
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Badge({ nonNominatif }: { nonNominatif: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold",
        nonNominatif ? "border-stone-300 bg-stone-200 text-stone-700" : "border-emerald-300 bg-emerald-100 text-emerald-800"
      )}
    >
      {nonNominatif ? "QR non nominatifs" : "Liste nominative"}
    </span>
  );
}

/* ── Carte d'une invitation unitaire (ou d'une ligne de lot) ── */

function InvitationCard({
  inv,
  inLot = false,
  onReinviter,
  onChanged,
}: {
  inv: InvitationRow;
  inLot?: boolean;
  onReinviter?: (draft: ReinviteDraft) => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const now = new Date();
  const statut = statutInvitation(inv, now);
  // Point 11 : gestion possible tant que l'invitation est ACTIVE en base —
  // y compris pour une invitation À VENIR (future-dated).
  const canManage = inv.status === "ACTIVE";
  // Point 13 : « Réinviter » uniquement sur l'HISTORIQUE (utilisée, expirée,
  // jamais venu, révoquée) — jamais sur une invitation active ou à venir.
  const historique = !canManage;

  async function revoke() {
    setBusy("revoke");
    try {
      await callApi(`/api/app/invitations/${inv.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke" }),
      });
      toast.success(`Accès de ${inv.guestName} révoqué : le QR est refusé à la guérite.`);
      onChanged();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Révocation impossible.");
    } finally {
      setBusy(null);
    }
  }

  async function prolonger() {
    setBusy("extend");
    try {
      await callApi(`/api/app/invitations/${inv.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "extend", hours: 1 }),
      });
      toast.success(`Fenêtre de ${inv.guestName} prolongée d'1 heure.`);
      onChanged();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Prolongation impossible.");
    } finally {
      setBusy(null);
    }
  }

  function reinviter() {
    onReinviter?.({
      guestName: inv.guestName,
      phone: inv.phone ?? "",
      type: inv.type,
      plate: inv.plate ?? "",
      persons: String(inv.persons || 1),
      vehicleAccess: inv.vehicleAccess,
      note: inv.note ?? "",
    });
  }

  const messagePartage = buildInvitationWhatsAppMessage({
    guestName: inv.guestName,
    hostName: "nous",
    logementName: inv.logementName,
    residenceName: inv.residenceName,
    startAt: new Date(inv.startAt),
    endAt: new Date(inv.endAt),
    qrCode: inv.qrCode,
    codeSecours: inv.codeSecours,
    origin: typeof window !== "undefined" ? window.location.origin : "",
  });
  const waShare = waMeLink(inv.phone, messagePartage) ?? `https://wa.me/?text=${encodeURIComponent(messagePartage)}`;

  return (
    <Card className={cn(inLot && "border-border bg-card")}>
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{inv.guestName}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {inv.residenceName} · {inv.logementName} · {INVITATION_TYPE_LABELS[inv.type] ?? inv.type}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge status={inv.type} />
            <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold", statut.cls)}>
              {statut.label}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatDateTime(inv.startAt)} → {formatTime(inv.endAt)}
          </span>
          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 font-medium">
            usage {inv.usedCount}/{inv.maxUses}
          </span>
          {/* Point 14 : le code de secours n'apparaît JAMAIS dans la liste —
              uniquement dans l'écran « Voir le QR » (écran dédié). */}
          {inv.plate ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium">
              <Car className="size-3" aria-hidden="true" /> {inv.plate}
            </span>
          ) : null}
          {inv.persons > 1 ? (
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 font-medium">
              {inv.persons} personnes
            </span>
          ) : null}
          {inv.vehicleAccess ? (
            <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 font-medium">véhicule autorisé</span>
          ) : null}
        </div>
        {/* Historique réel, issu des scans de guérite */}
        <p className={cn("text-xs font-medium", historiqueLigne(inv).cls)}>{historiqueLigne(inv).text}</p>
        {/* Point 14 : preuve d'envoi WhatsApp — jamais de code de secours en clair ici. */}
        {inv.whatsappStatus === "SENT" && inv.whatsappSentAt ? (
          <p className="text-xs font-semibold text-emerald-700">📲 Envoyé sur WhatsApp à {formatTime(inv.whatsappSentAt)}</p>
        ) : inv.whatsappStatus === "FAILED" ? (
          <p className="text-xs font-bold text-red-700">⚠️ WhatsApp non envoyé — renvoyez via le bouton WhatsApp.</p>
        ) : inv.whatsappStatus === "SKIPPED" ? (
          <p className="text-xs font-semibold text-amber-700">⚠️ WhatsApp non envoyé automatiquement — partagez via le bouton WhatsApp.</p>
        ) : null}
        {inv.note && !/^(QR|Lot)/.test(inv.note) ? <p className="text-xs italic text-muted-foreground">{inv.note}</p> : null}
        <div className="flex flex-wrap gap-2">
          {/* Point 13 : Voir le QR + WhatsApp seulement sur une invitation vivante —
              on n'envoie pas un QR expiré. L'historique garde un seul bouton : Réinviter. */}
          {canManage ? (
            <>
              <QrDialogButton inv={inv} />
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <a href={waShare} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
                </a>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-amber-300 text-amber-800 hover:bg-accent"
                onClick={() => void prolonger()}
                disabled={busy !== null}
              >
                {busy === "extend" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Timer className="h-4 w-4" aria-hidden="true" />}
                Prolonger de 1h
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-red-300 text-red-700 hover:bg-red-50"
                onClick={() => void revoke()}
                disabled={busy !== null}
              >
                {busy === "revoke" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <XCircle className="h-4 w-4" aria-hidden="true" />}
                Révoquer l&apos;accès
              </Button>
            </>
          ) : null}
          {historique && onReinviter ? (
            <Button variant="ghost" size="sm" className="gap-1.5" onClick={reinviter}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Réinviter
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function QrDialogButton({ inv }: { inv: InvitationRow }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <QrCode className="h-4 w-4" aria-hidden="true" /> Voir le QR
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>QR d&apos;accès — {inv.guestName}</DialogTitle>
          <DialogDescription>
            À présenter à la guérite de {inv.residenceName}. Valide du {formatDateTime(inv.startAt)} au {formatTime(inv.endAt)}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-2xl border border-border bg-white p-3">
            <QrImage value={invitationQrPayload(inv.qrCode)} size={140} />
          </div>
          <p className="font-mono text-sm font-bold tracking-wider text-emerald-800">{inv.qrCode}</p>
          {inv.codeSecours ? (
            <p className="text-center text-xs text-muted-foreground">
              Code de secours (sans smartphone) :{" "}
              <span className="font-mono text-sm font-bold tracking-widest text-emerald-900">{inv.codeSecours}</span>
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
