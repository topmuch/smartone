"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Clock,
  Info,
  Loader2,
  MessageCircle,
  PartyPopper,
  QrCode,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { invitationQrPayload } from "@/lib/qr";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatTime } from "@/lib/utils";

export type InvitationRow = {
  id: string;
  guestName: string;
  qrCode: string;
  type: string;
  status: string;
  startAt: string;
  endAt: string;
  maxUses: number;
  usedCount: number;
  note: string | null;
  logementId: string;
  logementName: string;
  residenceName: string;
};

type LogementOption = { id: string; name: string; residenceName: string; isPrimary: boolean };

type Props = { today: string; logements: LogementOption[]; invitations: InvitationRow[] };

async function callApi(url: string, options: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, options);
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Une erreur est survenue. Réessayez.");
  return data;
}

const TYPE_OPTIONS = [
  { value: "GUEST", label: "Invité" },
  { value: "DELIVERY", label: "Livreur" },
  { value: "ARTISAN", label: "Artisan" },
] as const;

export default function InviteClient({ today, logements, invitations }: Props) {
  const [tab, setTab] = useState("create");

  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="create" className="gap-1 py-2 sm:gap-1.5">
            <QrCode className="h-4 w-4" aria-hidden="true" /> Inviter
          </TabsTrigger>
          <TabsTrigger value="list" className="gap-1 py-2 sm:gap-1.5">
            <Users className="h-4 w-4" aria-hidden="true" />
            Mes invitations
            <span className="ml-0.5 rounded-full bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">
              {invitations.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="event" className="gap-1 py-2 sm:gap-1.5">
            <PartyPopper className="h-4 w-4" aria-hidden="true" /> Événement
          </TabsTrigger>
        </TabsList>

        <TabsContent value="create" className="mt-4">
          <SingleInviteForm today={today} logements={logements} onCreated={() => setTab("list")} />
        </TabsContent>
        <TabsContent value="list" className="mt-4">
          <InvitationList invitations={invitations} />
        </TabsContent>
        <TabsContent value="event" className="mt-4">
          <EventForm today={today} logements={logements} onCreated={() => setTab("list")} />
        </TabsContent>
      </Tabs>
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

/* ── Formulaire d'invitation simple ── */

function SingleInviteForm({
  today,
  logements,
  onCreated,
}: {
  today: string;
  logements: LogementOption[];
  onCreated: () => void;
}) {
  const router = useRouter();
  const [type, setType] = useState<string>("GUEST");
  const [logementId, setLogementId] = useState(logements[0]?.id ?? "");
  const [guestName, setGuestName] = useState("");
  const [date, setDate] = useState(today);
  const [timeStart, setTimeStart] = useState("18:00");
  const [timeEnd, setTimeEnd] = useState("22:00");
  const [loading, setLoading] = useState(false);

  const isDelivery = type === "DELIVERY";

  async function submit() {
    if (!logementId) {
      toast.error("Choisissez un logement.");
      return;
    }
    setLoading(true);
    try {
      const payload: Record<string, unknown> = { type, logementId };
      if (isDelivery) {
        payload.guestName = guestName.trim() || "Livreur";
      } else {
        if (guestName.trim().length < 2) {
          toast.error("Indiquez le nom de l'invité.");
          setLoading(false);
          return;
        }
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
      const created = (data.invitations as { guestName: string }[] | undefined)?.length ?? 1;
      toast.success(isDelivery ? "QR livreur généré : valable 15 minutes." : `QR créé pour ${created} invitation(s).`);
      setGuestName("");
      onCreated();
      router.refresh();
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
        </div>

        {isDelivery ? (
          <Alert className="border-amber-300 bg-accent text-accent-foreground">
            <Info className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>
              QR livreur : valable 15 minutes, usage unique, expiration automatique. Aucun autre champ nécessaire.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-name">Nom du visiteur</Label>
              <Input
                id="invite-name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder={type === "ARTISAN" ? "Ex. Modou Fall (plombier)" : "Ex. Aïssatou Ba"}
              />
            </div>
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
        )}

        <LogementSelect logements={logements} value={logementId} onChange={setLogementId} />

        <Button onClick={submit} disabled={loading} className="min-h-[44px] gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {isDelivery ? "Générer QR livreur" : "Créer le QR d'accès"}
        </Button>
      </CardContent>
    </Card>
  );
}

/* ── Formulaire événement (lot de QR) ── */

function EventForm({ today, logements, onCreated }: { today: string; logements: LogementOption[]; onCreated: () => void }) {
  const router = useRouter();
  const [prefix, setPrefix] = useState("Invité");
  const [count, setCount] = useState("10");
  const [date, setDate] = useState(today);
  const [timeStart, setTimeStart] = useState("15:00");
  const [timeEnd, setTimeEnd] = useState("21:00");
  const [logementId, setLogementId] = useState(logements[0]?.id ?? "");
  const [loading, setLoading] = useState(false);

  async function submit() {
    const parsed = Number.parseInt(count, 10);
    if (!Number.isFinite(parsed) || parsed < 2 || parsed > 50) {
      toast.error("Choisissez un nombre d'invités entre 2 et 50.");
      return;
    }
    if (prefix.trim().length < 2) {
      toast.error("Indiquez le préfixe des noms (ex. « Invité anniversaire »).");
      return;
    }
    setLoading(true);
    try {
      const data = await callApi("/api/app/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batch: true,
          batchCount: parsed,
          guestName: prefix.trim(),
          date,
          timeStart,
          timeEnd,
          logementId: logementId || undefined,
        }),
      });
      const created = (data.invitations as unknown[] | undefined)?.length ?? parsed;
      toast.success(`${created} QR créés pour votre événement.`);
      onCreated();
      router.refresh();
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
            Générez en un clic un lot de QR nominatifs pour un anniversaire, un dîner ou une cérémonie.
          </AlertDescription>
        </Alert>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-prefix">Préfixe des noms</Label>
            <Input id="event-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-count">Nombre d&apos;invités (2–50)</Label>
            <Input
              id="event-count"
              type="number"
              min={2}
              max={50}
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </div>
        </div>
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
          Créer le lot de QR
        </Button>
      </CardContent>
    </Card>
  );
}

/* ── Liste des invitations ── */

function InvitationList({ invitations }: { invitations: InvitationRow[] }) {
  if (invitations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
        <QrCode className="h-8 w-8 text-stone-400" aria-hidden="true" />
        <p className="text-sm font-semibold">Aucune invitation pour le moment</p>
        <p className="text-xs text-muted-foreground">
          Créez votre premier QR d&apos;accès depuis l&apos;onglet « Inviter ».
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {invitations.map((inv) => {
        const expired = inv.status === "ACTIVE" && new Date(inv.endAt) < new Date();
        const effectiveStatus = expired ? "EXPIRED" : inv.status;
        return (
          <Card key={inv.id}>
            <CardContent className="flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{inv.guestName}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {inv.residenceName} · {inv.logementName}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <StatusBadge status={inv.type} />
                  <StatusBadge status={effectiveStatus} />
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
              </div>
              {inv.note && <p className="text-xs italic text-muted-foreground">{inv.note}</p>}
              <div className="flex flex-wrap gap-2">
                <QrDialogButton inv={inv} />
                <WhatsAppShareButton inv={inv} />
                {inv.status === "ACTIVE" && !expired && <RevokeButton inv={inv} />}
                {inv.usedCount === 0 && <DeleteInvitationButton inv={inv} />}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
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
            À présenter à la guérite de {inv.residenceName}. Valide du {formatDateTime(inv.startAt)} au{" "}
            {formatTime(inv.endAt)}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <div className="rounded-2xl border border-border bg-white p-3">
            <QrImage value={invitationQrPayload(inv.qrCode)} size={140} />
          </div>
          <p className="font-mono text-sm font-bold tracking-wider text-emerald-800">{inv.qrCode}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function WhatsAppShareButton({ inv }: { inv: InvitationRow }) {
  const text =
    `Voici ton QR d'accès SmartOne pour ${inv.residenceName} (${inv.logementName}). ` +
    `Code : ${inv.qrCode}. Valide du ${formatDateTime(inv.startAt)} au ${formatTime(inv.endAt)}.`;
  return (
    <Button asChild variant="outline" size="sm" className="gap-1.5">
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
        <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
      </a>
    </Button>
  );
}

function RevokeButton({ inv }: { inv: InvitationRow }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function revoke() {
    setLoading(true);
    try {
      await callApi(`/api/app/invitations/${inv.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke" }),
      });
      toast.success(`Invitation de ${inv.guestName} révoquée : le QR est refusé à la guérite.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Révocation impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={revoke}
      disabled={loading}
      className="gap-1.5 border-amber-300 text-amber-800 hover:bg-accent"
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <XCircle className="h-4 w-4" aria-hidden="true" />}
      Révoquer
    </Button>
  );
}

function DeleteInvitationButton({ inv }: { inv: InvitationRow }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function remove() {
    setLoading(true);
    try {
      await callApi(`/api/app/invitations/${inv.id}`, { method: "DELETE" });
      toast.success("Invitation supprimée.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700">
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Supprimer
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Supprimer cette invitation ?</AlertDialogTitle>
          <AlertDialogDescription>
            Le QR de {inv.guestName} sera définitivement supprimé (jamais utilisé).
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Annuler</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              remove();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={loading}
          >
            {loading && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />}
            Supprimer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
