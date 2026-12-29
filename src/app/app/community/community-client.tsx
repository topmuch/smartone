"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { CalendarDays, Loader2, Plus, Users, Vote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EVENEMENT_CATEGORY_LABELS, GROUPE_THEME_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

type EventDto = {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  date: string;
  startMin: number;
  endMin: number | null;
  capacity: number | null;
  createdBy: string;
  inscriptionsCount: number;
  registered: boolean;
  qrCode: string | null;
  attended: boolean;
};
type GroupDto = {
  id: string;
  name: string;
  theme: string;
  description: string | null;
  members: { name: string; photo: string | null }[];
  membersCount: number;
  joined: boolean;
};
type PollDto = {
  id: string;
  question: string;
  options: string[];
  counts: number[];
  totalVotes: number;
  statut: string;
  closesAt: string | null;
  createdBy: string;
  votedOptionIndex: number | null;
};

const TABS = [
  { key: "events", label: "Événements", icon: CalendarDays },
  { key: "groups", label: "Groupes", icon: Users },
  { key: "polls", label: "Sondages", icon: Vote },
] as const;

function fmtSlot(startMin: number, endMin: number | null) {
  const fmt = (min: number) => `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`;
  return endMin ? `${fmt(startMin)}-${fmt(endMin)}` : fmt(startMin);
}

export function CommunityClient() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("events");
  const [data, setData] = useState<{ events: EventDto[]; groups: GroupDto[]; polls: PollDto[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Formulaire événement
  const [evTitle, setEvTitle] = useState("");
  const [evDesc, setEvDesc] = useState("");
  const [evLocation, setEvLocation] = useState("");
  const [evDate, setEvDate] = useState("");
  const [evHour, setEvHour] = useState("17");
  const [evCategory, setEvCategory] = useState("FETE");

  // Formulaire groupe
  const [grpName, setGrpName] = useState("");
  const [grpTheme, setGrpTheme] = useState("AUTRE");
  const [grpDesc, setGrpDesc] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/app/community", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setData(json);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function register(event: EventDto, cancel = false) {
    setBusy(event.id);
    try {
      const res = await fetch(`/api/app/community/events/${event.id}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cancel }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(cancel ? "Désinscription effectuée" : "Inscription confirmée — QR d'entrée généré");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function createEvent() {
    setBusy("create-event");
    try {
      const res = await fetch("/api/app/community/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: evTitle,
          description: evDesc,
          category: evCategory,
          location: evLocation,
          date: evDate,
          startMin: Number(evHour) * 60,
          endMin: Math.min(1440, Number(evHour) * 60 + 180),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success("Événement créé — toute la résidence est notifiée");
      setCreateOpen(false);
      setEvTitle("");
      setEvDesc("");
      setEvLocation("");
      setEvDate("");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function joinGroup(group: GroupDto, leave = false) {
    setBusy(group.id);
    try {
      const res = await fetch(`/api/app/community/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leave }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(leave ? "Vous avez quitté le groupe" : `Bienvenue dans « ${group.name} »`);
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function createGroup() {
    setBusy("create-group");
    try {
      const res = await fetch("/api/app/community/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: grpName, theme: grpTheme, description: grpDesc }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success("Groupe créé");
      setGrpName("");
      setGrpDesc("");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function vote(poll: PollDto, optionIndex: number) {
    setBusy(poll.id);
    try {
      const res = await fetch(`/api/app/community/polls/${poll.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionIndex }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Impossible");
        return;
      }
      toast.success(json.changed ? "Vote modifié" : "Vote enregistré");
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function showEventQr(event: EventDto) {
    if (!event.qrCode) return;
    const url = `/api/app/qr?payload=${encodeURIComponent(`SMART1|E:${event.qrCode}`)}`;
    setQrUrl(url);
  }

  if (!data) {
    return (
      <div className="flex items-center justify-center py-16 text-stone-500">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-stone-900">Communauté</h1>
          <p className="text-sm text-stone-500">La vie sociale de la résidence : événements, groupes, sondages</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)} className="bg-emerald-800 hover:bg-emerald-900">
          <Plus className="h-4 w-4" /> Créer
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-sm font-medium transition-colors",
                tab === t.key ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-stone-200 text-stone-600 hover:border-emerald-300"
              )}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === "events" && (
        <div className="flex flex-col gap-3">
          {data.events.length === 0 && <p className="text-sm text-stone-500">Aucun événement à venir. Créez le premier !</p>}
          {data.events.map((e) => (
            <Card key={e.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{e.title}</CardTitle>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                    {EVENEMENT_CATEGORY_LABELS[e.category] ?? e.category}
                  </span>
                </div>
                <CardDescription>
                  {e.date} · {fmtSlot(e.startMin, e.endMin)} · {e.location}
                  {e.capacity ? ` · ${e.inscriptionsCount}/${e.capacity} inscrits` : ` · ${e.inscriptionsCount} inscrits`}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="text-sm text-stone-600">{e.description}</p>
                <p className="text-xs text-stone-400">Proposé par {e.createdBy}</p>
                <div className="flex flex-wrap gap-2">
                  {e.registered ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => showEventQr(e)}>
                        Mon QR d'entrée
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => register(e, true)} disabled={busy === e.id} className="text-red-600">
                        Me désinscrire
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" onClick={() => register(e)} disabled={busy === e.id} className="bg-emerald-800 hover:bg-emerald-900">
                      {busy === e.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "M'inscrire en 1 clic"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "groups" && (
        <div className="flex flex-col gap-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Créer un groupe</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Input value={grpName} onChange={(e) => setGrpName(e.target.value)} placeholder="Nom du groupe (ex : Foot du dimanche)" />
              <Select value={grpTheme} onValueChange={setGrpTheme}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(GROUPE_THEME_LABELS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Textarea value={grpDesc} onChange={(e) => setGrpDesc(e.target.value)} placeholder="Description (optionnel)" rows={2} />
              <Button onClick={createGroup} disabled={busy === "create-group" || grpName.trim().length < 3} className="bg-emerald-800 hover:bg-emerald-900">
                {busy === "create-group" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer le groupe"}
              </Button>
            </CardContent>
          </Card>

          {data.groups.map((g) => (
            <Card key={g.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{g.name}</CardTitle>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600">
                    {GROUPE_THEME_LABELS[g.theme] ?? g.theme} · {g.membersCount} membre{g.membersCount > 1 ? "s" : ""}
                  </span>
                </div>
                {g.description && <CardDescription>{g.description}</CardDescription>}
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {g.members.map((m, i) => (
                    <span key={`${m.name}-${i}`} className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800">
                      {m.name}
                    </span>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant={g.joined ? "outline" : "default"}
                  onClick={() => joinGroup(g, g.joined)}
                  disabled={busy === g.id}
                  className={g.joined ? "text-red-600" : "bg-emerald-800 hover:bg-emerald-900"}
                >
                  {g.joined ? "Quitter le groupe" : "Rejoindre"}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {tab === "polls" && (
        <div className="flex flex-col gap-3">
          {data.polls.length === 0 && <p className="text-sm text-stone-500">Aucun sondage pour l'instant. Le syndic lance les votes depuis son espace.</p>}
          {data.polls.map((p) => (
            <Card key={p.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{p.question}</CardTitle>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", p.statut === "OPEN" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600")}>
                    {p.statut === "OPEN" ? "Ouvert" : "Clos"}
                  </span>
                </div>
                <CardDescription>
                  Vote par logement · {p.totalVotes} vote(s){p.closesAt ? ` · clôture ${formatDateTime(p.closesAt)}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {p.options.map((option, idx) => {
                  const count = p.counts[idx] ?? 0;
                  const pct = p.totalVotes > 0 ? Math.round((count / p.totalVotes) * 100) : 0;
                  const mine = p.votedOptionIndex === idx;
                  return (
                    <button
                      key={idx}
                      onClick={() => vote(p, idx)}
                      disabled={busy === p.id || p.statut !== "OPEN"}
                      className={cn(
                        "rounded-lg border p-2.5 text-left text-sm transition-colors",
                        mine ? "border-emerald-600 bg-emerald-50" : "border-stone-200 hover:border-emerald-300"
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {mine ? "✓ " : ""}
                          {option}
                        </span>
                        <span className="text-xs text-stone-500">
                          {count} vote(s) · {pct}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Dialog création (événement) */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Créer un événement</DialogTitle>
            <DialogDescription>Toute la résidence sera notifiée et pourra s'inscrire en 1 clic.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input value={evTitle} onChange={(e) => setEvTitle(e.target.value)} placeholder="Titre (ex : Tournoi de tennis)" />
            <Textarea value={evDesc} onChange={(e) => setEvDesc(e.target.value)} placeholder="Description" rows={3} />
            <Input value={evLocation} onChange={(e) => setEvLocation(e.target.value)} placeholder="Lieu (ex : Espace vert central)" />
            <div className="flex gap-2">
              <Input type="date" value={evDate} onChange={(e) => setEvDate(e.target.value)} className="flex-1" />
              <Select value={evHour} onValueChange={setEvHour}>
                <SelectTrigger className="w-[110px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, h) => (
                    <SelectItem key={h} value={String(h)}>
                      {String(h).padStart(2, "0")}h00
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Select value={evCategory} onValueChange={setEvCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(EVENEMENT_CATEGORY_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              onClick={createEvent}
              disabled={busy === "create-event" || !evTitle.trim() || !evDesc.trim() || !evLocation.trim() || !evDate}
              className="bg-emerald-800 hover:bg-emerald-900"
            >
              {busy === "create-event" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Créer l'événement"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog QR événement */}
      <Dialog open={Boolean(qrUrl)} onOpenChange={(open) => !open && setQrUrl(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Votre QR d'entrée événement</DialogTitle>
            <DialogDescription>Présentez ce QR à la guérite le jour de l'événement.</DialogDescription>
          </DialogHeader>
          {qrUrl && (
            <div className="flex justify-center">
              <Image src={qrUrl} alt="QR événement" width={260} height={260} unoptimized className="rounded-xl border" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
