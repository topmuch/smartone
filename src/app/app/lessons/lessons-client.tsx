"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, CalendarPlus, Clock, GraduationCap, MessageSquareQuote, Star, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { QrImage } from "@/components/smartone/QrImage";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { COURS_CATEGORY_LABELS, COURS_CATEGORIES } from "@/lib/constants";
import { coursQrPayload } from "@/lib/qr";
import { cn, formatDate } from "@/lib/utils";
import { minutesToLabel, dateStr, addDaysStr, dispoForDate, isoWeekday, type Disponibilites } from "@/lib/amenities";

type AvisDto = { id: string; rating: number; comment: string | null; authorName: string; logementName: string; createdAt: string };

type PrestataireDto = {
  id: string;
  name: string;
  photo: string | null;
  categories: string[];
  pricePerHour: number;
  bio: string | null;
  rating: number;
  ratingCount: number;
  disponibilites: Disponibilites;
  avis: AvisDto[];
};

type PackDto = { id: string; prestataireId: string; prestataireName: string; sessions: number; used: number; remaining: number; price: number };

type ReservationDto = {
  id: string;
  prestataireId: string;
  prestataireName: string;
  date: string;
  startMin: number;
  endMin: number;
  statut: string;
  qrCode: string;
  reviewed: boolean;
  isFuture: boolean;
  checkoutUrl: string | null;
};

const DAY_LABELS = ["", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

function Stars({ rating, count }: { rating: number; count: number }) {
  return (
    <span className="flex items-center gap-1 text-sm">
      <Star className={cn("h-4 w-4", rating >= 1 ? "fill-amber-400 text-amber-400" : "text-stone-300")} />
      <b>{rating > 0 ? rating.toFixed(1) : "—"}</b>
      <span className="text-xs text-muted-foreground">({count} avis)</span>
    </span>
  );
}

function dispoSummary(dispo: Disponibilites): string {
  const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => dispo[String(d)]);
  if (days.length === 0) return "Tous les jours · 8h-22h";
  return days.map((d) => {
    const range = dispo[String(d)]!;
    return `${DAY_LABELS[d]} ${range.startHour}h-${range.endHour}h`;
  }).join(" · ");
}

export function LessonsClient() {
  const [profs, setProfs] = useState<PrestataireDto[]>([]);
  const [packs, setPacks] = useState<PackDto[]>([]);
  const [reservations, setReservations] = useState<ReservationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<PrestataireDto | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [qrReservation, setQrReservation] = useState<ReservationDto | null>(null);
  const [reviewing, setReviewing] = useState<ReservationDto | null>(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: "" });
  const [busy, setBusy] = useState(false);

  const [bookForm, setBookForm] = useState({ date: dateStr(), startHour: "17", hours: "1", moyen: "WAVE" });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/app/lessons");
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      toast.error(data.error ?? "Erreur de chargement");
      return;
    }
    setProfs(data.prestataires);
    setPacks(data.packs);
    setReservations(data.reservations);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function openDetail(p: PrestataireDto) {
    const res = await fetch(`/api/app/lessons/${p.id}`);
    const data = await res.json();
    if (res.ok) setDetail({ ...data.prestataire, avis: data.avis });
    else setDetail(p);
  }

  function openBooking(p: PrestataireDto) {
    setDetail(p);
    // Heure de départ alignée sur la disponibilité du prof aujourd'hui
    const todayDispo = dispoForDate(p.disponibilites, bookForm.date);
    const start = Math.max(todayDispo.startHour, 8);
    setBookForm((f) => ({ ...f, startHour: String(Math.min(start, todayDispo.endHour - 1)) }));
    setBookOpen(true);
  }

  async function book() {
    if (!detail) return;
    setBusy(true);
    const res = await fetch(`/api/app/lessons/${detail.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: bookForm.date,
        startHour: Number(bookForm.startHour),
        hours: Number(bookForm.hours),
        moyen: bookForm.moyen,
      }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Réservation impossible");
      return;
    }
    if (data.pendingPayment && data.checkoutUrl) {
      toast.info("Créneau réservé — finalisez le paiement chez l'opérateur pour confirmer le cours.");
      setBookOpen(false);
      await load();
      window.location.href = data.checkoutUrl;
      return;
    }
    toast.success(data.usedPack ? "Cours réservé — 1 séance déduite de votre pack." : "Cours réservé et payé. Le QR d'accès du prof est généré.");
    setBookOpen(false);
    await load();
    if (data.qrCode && !data.usedPack) {
      setQrReservation({
        id: data.id,
        prestataireId: detail.id,
        prestataireName: detail.name,
        date: bookForm.date,
        startMin: Number(bookForm.startHour) * 60,
        endMin: Number(bookForm.startHour) * 60 + Number(bookForm.hours) * 60,
        statut: "CONFIRMED",
        qrCode: data.qrCode,
        reviewed: false,
        isFuture: true,
        checkoutUrl: null,
      });
    }
  }

  async function buyPack() {
    if (!detail) return;
    setBusy(true);
    const res = await fetch(`/api/app/lessons/${detail.id}?moyen=${bookForm.moyen}`, { method: "PUT" });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Achat impossible");
      return;
    }
    toast.info("Redirection vers le paiement sécurisé — le pack est activé après confirmation.");
    await load();
    window.location.href = data.checkoutUrl;
  }

  async function reservationAction(r: ReservationDto, action: "cancel" | "complete" | "pay") {
    const res = await fetch(`/api/app/lessons/reservations/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    if (action === "pay" && data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
      return;
    }
    toast.success(action === "cancel" ? "Réservation annulée." : action === "complete" ? "Cours marqué terminé — pensez à noter le prof !" : "Session de paiement ouverte.");
    await load();
  }

  async function submitReview() {
    if (!reviewing) return;
    setBusy(true);
    const res = await fetch(`/api/app/lessons/reservations/${reviewing.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reviewForm),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Avis impossible");
      return;
    }
    toast.success("Merci ! Votre avis est visible par les voisins.");
    setReviewing(null);
    await load();
  }

  // Heures de début proposées : uniquement dans les disponibilités du prof pour la date choisie
  const bookableHours = (() => {
    if (!detail) return Array.from({ length: 15 }, (_, i) => i + 8);
    const dispo = dispoForDate(detail.disponibilites, bookForm.date);
    const out: number[] = [];
    for (let h = dispo.startHour; h + Number(bookForm.hours || 1) <= dispo.endHour; h++) out.push(h);
    return out.length > 0 ? out : [dispo.startHour];
  })();

  const myPacksFor = (prestataireId: string) => packs.filter((k) => k.prestataireId === prestataireId).reduce((a, k) => a + k.remaining, 0);
  const upcoming = reservations.filter((r) => r.isFuture && ["CONFIRMED", "PENDING"].includes(r.statut));
  const past = reservations.filter((r) => !upcoming.includes(r));

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Cours à domicile</h1>
        <p className="mt-1 text-sm text-muted-foreground">Profs et coachs validés par votre résidence, notés par les voisins.</p>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && profs.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          Aucun prof validé pour le moment. Le syndic ajoute les prestataires validés depuis son tableau de bord.
        </Card>
      )}

      {profs.map((p) => {
        const remaining = myPacksFor(p.id);
        return (
          <Card key={p.id}>
            <CardContent className="flex items-center gap-3 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.photo || "/icons/icon-192.svg"}
                alt={p.name}
                className="h-14 w-14 cursor-pointer rounded-2xl border object-cover"
                onClick={() => openDetail(p)}
              />
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openDetail(p)}>
                <p className="font-semibold">{p.name}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                  {p.categories.map((c) => COURS_CATEGORY_LABELS[c] ?? c).join(", ")}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3">
                  <Stars rating={p.rating} count={p.ratingCount} />
                  <span className="text-sm font-bold text-emerald-700">{p.pricePerHour.toLocaleString("fr-FR")} FCFA/h</span>
                  {remaining > 0 && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Pack : {remaining} séance{remaining > 1 ? "s" : ""} restante{remaining > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              </div>
              <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => openBooking(p)}>
                <CalendarPlus className="mr-1 h-3.5 w-3.5" /> Réserver
              </Button>
            </CardContent>
          </Card>
        );
      })}

      {(upcoming.length > 0 || past.length > 0) && (
        <>
          <h2 className="pt-2 text-base font-semibold">Mes cours</h2>
          {upcoming.map((r) => (
            <Card key={r.id} className={cn(r.statut === "PENDING" && "border-amber-300 bg-amber-50/40")}>
              <CardContent className="flex items-center gap-3 p-4">
                <span className={cn(
                  "flex h-10 w-10 items-center justify-center rounded-xl",
                  r.statut === "PENDING" ? "bg-amber-100 text-amber-700" : "bg-blue-50 text-blue-700"
                )}>
                  {r.statut === "PENDING" ? <Clock className="h-5 w-5" /> : <BookOpenCheck className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {r.prestataireName}
                    {r.statut === "PENDING" && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Paiement en attente</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(r.date)} · {minutesToLabel(r.startMin)}-{minutesToLabel(r.endMin)}
                  </p>
                </div>
                <div className="flex flex-col gap-1.5">
                  {r.statut === "PENDING" ? (
                    <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => reservationAction(r, "pay")}>
                      <Wallet className="mr-1 h-3.5 w-3.5" /> Payer
                    </Button>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setQrReservation(r)}>
                      QR prof
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="text-red-600 hover:bg-red-50" onClick={() => reservationAction(r, "cancel")}>
                    <XCircle className="mr-1 h-3.5 w-3.5" /> Annuler
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {past.filter((r) => r.statut === "DONE").slice(0, 8).map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm">
              <div>
                <p className="font-medium">{r.prestataireName} · {formatDate(r.date)}</p>
                <p className="text-xs text-muted-foreground">{minutesToLabel(r.startMin)}-{minutesToLabel(r.endMin)}</p>
              </div>
              {!r.reviewed && (
                <Button size="sm" variant="outline" className="text-amber-700 hover:bg-amber-50" onClick={() => setReviewing(r)}>
                  <Star className="mr-1 h-3.5 w-3.5" /> Noter
                </Button>
              )}
            </div>
          ))}
        </>
      )}

      {/* Fiche prof */}
      <Dialog open={detail !== null && !bookOpen} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{detail?.name}</DialogTitle>
            <DialogDescription>
              {detail?.categories.map((c) => COURS_CATEGORY_LABELS[c] ?? c).join(", ")}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={detail.photo || "/icons/icon-192.svg"} alt={detail.name} className="h-16 w-16 rounded-2xl border object-cover" />
                <div className="flex-1">
                  <Stars rating={detail.rating} count={detail.ratingCount} />
                  <p className="mt-1 text-sm font-bold text-emerald-700">{detail.pricePerHour.toLocaleString("fr-FR")} FCFA / heure</p>
                </div>
              </div>
              {detail.bio && <p className="text-sm text-muted-foreground">{detail.bio}</p>}
              <div className="rounded-xl border p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Clock className="h-3.5 w-3.5" /> Disponibilités
                </p>
                <p className="mt-1 text-xs">{dispoSummary(detail.disponibilites)}</p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <MessageSquareQuote className="h-3.5 w-3.5" /> Avis des voisins ({detail.avis.length})
                </p>
                {detail.avis.length === 0 && (
                  <p className="mt-1.5 rounded-xl border border-dashed p-3 text-xs text-muted-foreground">
                    Aucun avis pour le moment — soyez le premier à noter ce prof après votre cours.
                  </p>
                )}
                <div className="mt-1.5 max-h-56 space-y-1.5 overflow-y-auto">
                  {detail.avis.map((a) => (
                    <div key={a.id} className="rounded-xl border p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <p className="font-semibold">{a.authorName} <span className="font-normal text-muted-foreground">· {a.logementName}</span></p>
                        <span className="flex">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star key={n} className={cn("h-3 w-3", n <= a.rating ? "fill-amber-400 text-amber-400" : "text-stone-300")} />
                          ))}
                        </span>
                      </div>
                      {a.comment && <p className="mt-1 text-muted-foreground">{a.comment}</p>}
                      <p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(a.createdAt.slice(0, 10))}</p>
                    </div>
                  ))}
                </div>
              </div>
              <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => openBooking(detail)}>
                <CalendarPlus className="mr-1.5 h-4 w-4" /> Réserver un créneau
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Réservation */}
      <Dialog open={bookOpen} onOpenChange={(open) => !open && setBookOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Réserver — {detail?.name}</DialogTitle>
            <DialogDescription>
              {myPacksFor(detail?.id ?? "") > 0
                ? `Votre pack couvre ${myPacksFor(detail?.id ?? "")} séance(s) — réservation gratuite.`
                : "Sans pack, la séance est payée à la réservation (Wave / Orange Money) et confirmée après paiement."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="bk-date">Date</Label>
                <Input
                  id="bk-date"
                  type="date"
                  min={dateStr()}
                  max={addDaysStr(dateStr(), 30)}
                  value={bookForm.date}
                  onChange={(e) => setBookForm({ ...bookForm, date: e.target.value, startHour: "17" })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bk-hour">Heure de début</Label>
                <Select value={bookForm.startHour} onValueChange={(v) => setBookForm({ ...bookForm, startHour: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {bookableHours.map((h) => (
                      <SelectItem key={h} value={String(h)}>{h}h00</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Durée</Label>
                <Select value={bookForm.hours} onValueChange={(v) => setBookForm({ ...bookForm, hours: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3].map((h) => (
                      <SelectItem key={h} value={String(h)}>{h} heure{h > 1 ? "s" : ""}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Paiement</Label>
                <Select value={bookForm.moyen} onValueChange={(v) => setBookForm({ ...bookForm, moyen: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WAVE">Wave</SelectItem>
                    <SelectItem value="OM">Orange Money</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {detail && bookForm.date && (
              <p className="rounded-xl bg-muted p-2.5 text-xs text-muted-foreground">
                Disponibilités le {DAY_LABELS[isoWeekday(bookForm.date)]} :{" "}
                {(() => {
                  const dispo = dispoForDate(detail.disponibilites, bookForm.date);
                  return `${dispo.startHour}h-${dispo.endHour}h`;
                })()}
              </p>
            )}
            {myPacksFor(detail?.id ?? "") === 0 && detail && (
              <p className="text-sm text-muted-foreground">
                Total : {(detail.pricePerHour * Number(bookForm.hours || 1)).toLocaleString("fr-FR")} FCFA · ou pack 10 cours à{" "}
                {(detail.pricePerHour * 9).toLocaleString("fr-FR")} FCFA (-10%)
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button onClick={book} disabled={busy} className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700">
              Réserver {myPacksFor(detail?.id ?? "") > 0 ? "(pack)" : "et payer"}
            </Button>
            {myPacksFor(detail?.id ?? "") === 0 && detail && (
              <Button onClick={buyPack} disabled={busy} variant="outline" className="flex-1">
                <Wallet className="mr-1.5 h-4 w-4" /> Acheter pack 10
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* QR prof visiteur */}
      <Dialog open={qrReservation !== null} onOpenChange={(open) => !open && setQrReservation(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>QR d&apos;accès visiteur — prof</DialogTitle>
            <DialogDescription>
              {qrReservation && `${qrReservation.prestataireName} · ${formatDate(qrReservation.date)} ${minutesToLabel(qrReservation.startMin)}`}
            </DialogDescription>
          </DialogHeader>
          {qrReservation && (
            <div className="flex flex-col items-center gap-3">
              <QrImage value={coursQrPayload(qrReservation.qrCode)} size={220} />
              <p className="text-center text-xs text-muted-foreground">
                Montrez ce QR à la guérite le jour du cours — le gardien autorise l&apos;accès du prof automatiquement.
              </p>
              <p className="rounded bg-muted px-2 py-1 font-mono text-xs">{qrReservation.qrCode}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Noter */}
      <Dialog open={reviewing !== null} onOpenChange={(open) => !open && setReviewing(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Notez {reviewing?.prestataireName}</DialogTitle>
            <DialogDescription>Votre note (1 à 5) et votre commentaire sont visibles par les voisins.</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setReviewForm({ ...reviewForm, rating: n })}
                aria-label={`${n} étoile${n > 1 ? "s" : ""}`}
              >
                <Star className={cn("h-8 w-8", n <= reviewForm.rating ? "fill-amber-400 text-amber-400" : "text-stone-300")} />
              </button>
            ))}
          </div>
          <Textarea rows={3} placeholder="Commentaire (optionnel)…" value={reviewForm.comment} onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })} />
          <Button onClick={submitReview} disabled={busy} className="w-full bg-emerald-600 text-white hover:bg-emerald-700">
            <GraduationCap className="mr-1.5 h-4 w-4" /> Envoyer mon avis
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
