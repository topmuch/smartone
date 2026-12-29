"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Vote, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn, formatDateTime } from "@/lib/utils";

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

export function CommunityManagerClient() {
  const [polls, setPolls] = useState<PollDto[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);

  const load = useCallback(async () => {
    const res = await fetch("/api/manager/community", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setPolls(json.polls ?? []);
    else toast.error(json.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function createPoll() {
    setBusy("create");
    const res = await fetch("/api/app/community/polls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, options: options.filter((o) => o.trim()) }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? "Impossible");
      return;
    }
    toast.success("Sondage lancé — tous les logements sont notifiés");
    setOpen(false);
    setQuestion("");
    setOptions(["", ""]);
    await load();
  }

  async function closePoll(poll: PollDto) {
    setBusy(poll.id);
    const res = await fetch("/api/app/community/polls", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: poll.id }),
    });
    const json = await res.json();
    if (!res.ok) {
      toast.error(json.error ?? "Impossible");
      return;
    }
    toast.success(json.winners?.length ? `Sondage clos — gagnant : ${json.winners.join(" / ")}` : "Sondage clos");
    await load();
  }

  if (!polls) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Communauté — sondages du syndic</h1>
          <p className="text-sm text-muted-foreground">Un vote par logement, résultats en direct, clôture notifiée à tous</p>
        </div>
        <Button onClick={() => setOpen(true)} className="bg-emerald-600 hover:bg-emerald-700">
          <Plus className="mr-1.5 h-4 w-4" /> Nouveau sondage
        </Button>
      </div>

      <div className="flex flex-col gap-3">
        {polls.length === 0 && <p className="text-sm text-muted-foreground">Aucun sondage pour l'instant.</p>}
        {polls.map((p) => (
          <Card key={p.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Vote className="h-4 w-4" /> {p.question}
                </CardTitle>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", p.statut === "OPEN" ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600")}>
                  {p.statut === "OPEN" ? "Ouvert" : "Clos"}
                </span>
              </div>
              <CardDescription>
                {p.totalVotes} vote(s) par logement{p.closesAt ? ` · clôture ${formatDateTime(p.closesAt)}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-1.5">
              {p.options.map((opt, idx) => {
                const count = p.counts[idx] ?? 0;
                const pct = p.totalVotes > 0 ? Math.round((count / p.totalVotes) * 100) : 0;
                return (
                  <div key={idx} className="flex items-center justify-between rounded-lg border border-stone-100 px-3 py-2 text-sm">
                    <span className="font-medium">{opt}</span>
                    <span className="text-xs text-muted-foreground">{count} vote(s) · {pct}%</span>
                  </div>
                );
              })}
              {p.statut === "OPEN" && (
                <Button size="sm" variant="outline" onClick={() => closePoll(p)} disabled={busy === p.id} className="mt-1 w-fit">
                  <XCircle className="mr-1.5 h-4 w-4" /> Clore le sondage et annoncer le résultat
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nouveau sondage</DialogTitle>
            <DialogDescription>Exemple : « On repeint le hall en blanc ou beige ? » — un vote par logement.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Question" />
            {options.map((opt, idx) => (
              <Input
                key={idx}
                value={opt}
                onChange={(e) => setOptions((prev) => prev.map((o, i) => (i === idx ? e.target.value : o)))}
                placeholder={`Option ${idx + 1}`}
              />
            ))}
            {options.length < 6 && (
              <Button variant="ghost" size="sm" onClick={() => setOptions((prev) => [...prev, ""])} className="w-fit">
                + Ajouter une option
              </Button>
            )}
            <Button onClick={createPoll} disabled={busy === "create" || !question.trim() || options.filter((o) => o.trim()).length < 2} className="bg-emerald-600 hover:bg-emerald-700">
              {busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Lancer le sondage"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
