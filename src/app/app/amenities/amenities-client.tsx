"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Hourglass,
  PartyPopper,
  QrCode,
  Volleyball,
  Waves,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { reservationQrPayload } from "@/lib/qr";
import { minutesToLabel, dayLabel } from "@/lib/amenities";
import { cn } from "@/lib/utils";

type SlotDto = {
  startMin: number;
  endMin: number;
  taken: number;
  capacity: number;
  full: boolean;
  mine: string | null;
  past: boolean;
};

type EspaceDto = {
  id: string;
  name: string;
  icon: string;
  capacity: number;
  openHour: number;
  closeHour: number;
  slotMinutes: number;
  slots: SlotDto[];
};

type ReservationDto = {
  id: string;
  espaceName: string;
  icon: string;
  logementName: string;
  date: string;
  startMin: number;
  endMin: number;
  statut: string;
  qrCode: string;
  checkedIn: boolean;
  isFuture: boolean;
};

const ESPACE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Waves: Waves,
  Dumbbell: Dumbbell,
  Volleyball: Volleyball,
  PartyPopper: PartyPopper,
};

function EspaceIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = ESPACE_ICONS[icon] ?? Waves;
  return <Icon className={className} />;
}

const STATUT_LABELS: Record<string, { label: string; className: string }> = {
  CONFIRMED: { label: "Confirmée", className: "bg-emerald-100 text-emerald-800" },
  WAITLIST: { label: "Liste d'attente", className: "bg-amber-100 text-amber-800" },
  USED: { label: "Utilisée", className: "bg-blue-100 text-blue-800" },
  CANCELLED: { label: "Annulée", className: "bg-stone-100 text-stone-600" },
  MISSED: { label: "Non honorée", className: "bg-stone-100 text-stone-600" },
};

export function AmenitiesClient() {
  const [espaces, setEspaces] = useState<EspaceDto[]>([]);
  const [days, setDays] = useState<string[]>([]);
  const [dayIndex, setDayIndex] = useState(0);
  const [date, setDate] = useState<string>("");
  const [blockedUntil, setBlockedUntil] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedEspace, setSelectedEspace] = useState<EspaceDto | null>(null);
  const [bookings, setBookings] = useState<ReservationDto[]>([]);
  const [qrReservation, setQrReservation] = useState<ReservationDto | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);

  const loadCalendar = useCallback(async (d: string) => {
    setLoading(true);
    const res = await fetch(`/api/app/espaces?date=${d}`);
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      toast.error(data.error ?? "Erreur de chargement");
      return;
    }
    setEspaces(data.espaces);
    if (!date) setDate(data.date);
    if (data.days?.length) setDays(data.days);
    setBlockedUntil(data.bookingBlockedUntil ?? null);
    return data.espaces as EspaceDto[];
  }, [date]);

  const loadBookings = useCallback(async () => {
    const res = await fetch("/api/app/reservations");
    const data = await res.json();
    if (res.ok) setBookings(data.reservations);
  }, []);

  useEffect(() => {
    (async () => {
      await loadCalendar(new Date().toISOString().slice(0, 10));
      await loadBookings();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Temps réel : rafraîchissement du calendrier (créneaux des voisins) toutes les 45 s
  // + rafraîchissement immédiat au retour sur l'onglet.
  useEffect(() => {
    const timer = setInterval(() => {
      const target = days[dayIndex] ?? date;
      if (target) void loadCalendar(target);
    }, 45_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        const target = days[dayIndex] ?? date;
        if (target) void loadCalendar(target);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [days, dayIndex, date, loadCalendar]);

  async function goToDay(delta: number) {
    if (days.length === 0) return;
    const next = Math.min(days.length - 1, Math.max(0, dayIndex + delta));
    setDayIndex(next);
    await loadCalendar(days[next] ?? new Date().toISOString().slice(0, 10));
  }

  async function book(espace: EspaceDto, slot: SlotDto) {
    if (!date) return;
    setBookingId(`${espace.id}:${slot.startMin}`);
    const res = await fetch("/api/app/espaces/book", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ espaceId: espace.id, date, startMin: slot.startMin }),
    });
    const data = await res.json();
    setBookingId(null);
    if (!res.ok) {
      toast.error(data.error ?? "Réservation impossible");
      return;
    }
    if (data.statut === "CONFIRMED") {
      toast.success(`Créneau réservé : ${espace.name} ${minutesToLabel(slot.startMin)}-${minutesToLabel(slot.endMin)}`);
    } else {
      toast.info("Créneau complet — vous êtes en liste d'attente. Alerte automatique si une place se libère.");
    }
    const updated = (await loadCalendar(date)) as EspaceDto[];
    const updatedEspace = updated?.find((e) => e.id === espace.id) ?? null;
    setSelectedEspace(updatedEspace);
    await loadBookings();
  }

  async function cancel(reservation: ReservationDto) {
    const res = await fetch("/api/app/reservations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: reservation.id }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Annulation impossible");
      return;
    }
    if (data.penalized) {
      toast.error("Annulation tardive (moins de 2h avant) : vos réservations sont bloquées pendant 48h.");
    } else {
      toast.success("Réservation annulée.");
    }
    await Promise.all([loadCalendar(date), loadBookings()]);
  }

  const futureBookings = useMemo(() => bookings.filter((b) => b.isFuture && b.statut !== "CANCELLED"), [bookings]);
  const historyBookings = useMemo(() => bookings.filter((b) => !futureBookings.includes(b)), [bookings, futureBookings]);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Espaces communs</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Réservez piscine, tennis, salle de sport ou salle de fête en temps réel.
        </p>
      </div>

      {blockedUntil && (
        <Card className="border-red-300 bg-red-50 p-4 text-sm text-red-800">
          Pénalité active : vos réservations sont bloquées jusqu&apos;au{" "}
          <b>{new Date(blockedUntil).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</b>{" "}
          suite à une annulation tardive.
        </Card>
      )}

      <Tabs defaultValue="espaces">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="espaces">Espaces</TabsTrigger>
          <TabsTrigger value="calendrier">Calendrier</TabsTrigger>
          <TabsTrigger value="mes">Mes réservations</TabsTrigger>
        </TabsList>

        {/* ── Liste des espaces ── */}
        <TabsContent value="espaces" className="mt-4 space-y-3">
          {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
          {!loading && espaces.length === 0 && (
            <Card className="p-8 text-center">
              <Waves className="mx-auto h-9 w-9 text-muted-foreground/40" />
              <p className="mt-3 text-sm text-muted-foreground">
                Aucun espace commun créé pour le moment. Le syndic peut en créer depuis son tableau de bord.
              </p>
            </Card>
          )}
          {espaces.map((e) => {
            const freeSlots = e.slots.filter((s) => !s.full && !s.past && !s.mine).length;
            return (
              <Card
                key={e.id}
                className="cursor-pointer transition-colors hover:bg-muted/40"
                onClick={() => {
                  setSelectedEspace(e);
                  setDayIndex(0);
                  loadCalendar(days[0] ?? new Date().toISOString().slice(0, 10));
                }}
              >
                <CardContent className="flex items-center gap-4 p-4">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <EspaceIcon icon={e.icon} className="h-6 w-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{e.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" /> {e.openHour}h-{e.closeHour}h · créneaux de {e.slotMinutes} min · max {e.capacity} logement{e.capacity > 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={cn("text-sm font-bold", freeSlots > 0 ? "text-emerald-700" : "text-stone-500")}>
                      {freeSlots > 0 ? `${freeSlots} libre${freeSlots > 1 ? "s" : ""}` : "Complet"}
                    </p>
                    <p className="text-[11px] text-muted-foreground">aujourd&apos;hui</p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </TabsContent>

        {/* ── Calendrier temps réel ── */}
        <TabsContent value="calendrier" className="mt-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="icon" onClick={() => goToDay(-1)} disabled={dayIndex === 0}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <p className="text-sm font-semibold capitalize">
              {date ? `${dayLabel(date)} ${date.slice(8, 10)}/${date.slice(5, 7)}` : "—"}
            </p>
            <Button variant="outline" size="icon" onClick={() => goToDay(1)} disabled={dayIndex >= days.length - 1}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {!selectedEspace && <p className="text-sm text-muted-foreground">Choisissez d&apos;abord un espace dans l&apos;onglet Espaces.</p>}
          {selectedEspace && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <EspaceIcon icon={selectedEspace.icon} className="h-5 w-5 text-emerald-700" />
                  {selectedEspace.name}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                {selectedEspace.slots.map((s) => {
                  const mine = s.mine;
                  return (
                    <div
                      key={s.startMin}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border p-3",
                        mine === "CONFIRMED" && "border-emerald-400 bg-emerald-50",
                        mine === "USED" && "border-blue-400 bg-blue-50",
                        mine === "WAITLIST" && "border-amber-400 bg-amber-50",
                        !mine && s.full && "border-stone-300 bg-stone-50",
                        !mine && !s.full && !s.past && "border-emerald-200",
                        s.past && !mine && "opacity-60"
                      )}
                    >
                      <div>
                        <p className="text-sm font-semibold">
                          {minutesToLabel(s.startMin)} - {minutesToLabel(s.endMin)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {mine === "WAITLIST"
                            ? "En liste d'attente"
                            : mine
                              ? "Réservé par votre logement"
                              : s.past
                                ? "Passé"
                                : s.full
                                  ? "Complet"
                                  : `Libre · ${s.taken}/${s.capacity}`}
                        </p>
                      </div>
                      {!mine && !s.past && (
                        <Button
                          size="sm"
                          variant={s.full ? "outline" : "default"}
                          disabled={bookingId === `${selectedEspace.id}:${s.startMin}` || Boolean(blockedUntil)}
                          onClick={() => book(selectedEspace, s)}
                          className={s.full ? "text-amber-800" : "bg-emerald-600 text-white hover:bg-emerald-700"}
                        >
                          {s.full ? (
                            <>
                              <Hourglass className="mr-1 h-3.5 w-3.5" /> Liste d&apos;attente
                            </>
                          ) : (
                            "Réserver"
                          )}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ── Mes réservations ── */}
        <TabsContent value="mes" className="mt-4 space-y-3">
          {futureBookings.length === 0 && (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Aucune réservation à venir. Maximum 2 réservations actives par logement.
            </Card>
          )}
          {futureBookings.map((r) => {
            const badge: { label: string; className: string } = STATUT_LABELS[r.statut] ?? { label: r.statut, className: "bg-stone-100 text-stone-600" };
            return (
              <Card key={r.id}>
                <CardContent className="flex items-center gap-3 p-4">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                    <EspaceIcon icon={r.icon} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {r.espaceName}
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", badge.className)}>{badge.label}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {dayLabel(r.date)} {r.date.slice(8, 10)}/{r.date.slice(5, 7)} · {minutesToLabel(r.startMin)}-{minutesToLabel(r.endMin)} · {r.logementName}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {r.statut === "CONFIRMED" && (
                      <Button size="sm" variant="outline" onClick={() => setQrReservation(r)}>
                        <QrCode className="mr-1 h-3.5 w-3.5" /> QR
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50" onClick={() => cancel(r)}>
                      <XCircle className="mr-1 h-3.5 w-3.5" /> Annuler
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {historyBookings.length > 0 && (
            <>
              <h2 className="pt-2 text-sm font-semibold text-muted-foreground">Historique</h2>
              {historyBookings.slice(0, 10).map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm">
                  <span className="font-medium">{r.espaceName}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.date.slice(8, 10)}/{r.date.slice(5, 7)} · {minutesToLabel(r.startMin)} · {(STATUT_LABELS[r.statut] ?? { label: r.statut }).label}
                  </span>
                </div>
              ))}
            </>
          )}
        </TabsContent>
      </Tabs>

      {/* QR de réservation */}
      <Dialog open={qrReservation !== null} onOpenChange={(open) => !open && setQrReservation(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>QR de réservation</DialogTitle>
            <DialogDescription>
              {qrReservation?.espaceName} — {qrReservation && `${dayLabel(qrReservation.date)} ${minutesToLabel(qrReservation.startMin)}-${minutesToLabel(qrReservation.endMin)}`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3">
            {qrReservation && <QrImage value={reservationQrPayload(qrReservation.qrCode)} size={220} />}
            <p className="text-center text-xs text-muted-foreground">
              Présentez ce QR au gardien à l&apos;entrée de l&apos;espace. Un seul scan par réservation.
            </p>
            {qrReservation && (
              <p className="rounded bg-muted px-2 py-1 font-mono text-xs">{qrReservation.qrCode}</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
