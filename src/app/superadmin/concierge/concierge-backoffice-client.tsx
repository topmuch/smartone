"use client";

import { useCallback, useEffect, useState } from "react";
import { Crown, Loader2, Send, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CONCIERGE_CATEGORY_LABELS, CONCIERGE_STATUS_LABELS } from "@/lib/constants";
import { cn, formatDateTime, formatPhone } from "@/lib/utils";

type MessageDto = { id: string; senderRole: string; senderName: string; content: string; createdAt: string };

type DemandeDto = {
  id: string;
  category: string | null;
  description: string;
  statut: string;
  prixPropose: number | null;
  devisValide: boolean;
  paye: boolean;
  paymentRef: string | null;
  createdAt: string;
  updatedAt: string;
  logementName: string;
  authorName: string;
  authorPhone: string;
  messages: MessageDto[];
};

const STATUT_CLASSES: Record<string, string> = {
  RECUE: "bg-blue-100 text-blue-800",
  EN_COURS: "bg-amber-100 text-amber-800",
  DEVIS_PROPOSE: "bg-purple-100 text-purple-800",
  VALIDEE: "bg-emerald-100 text-emerald-800",
  TERMINEE: "bg-stone-100 text-stone-700",
  ANNULEE: "bg-red-100 text-red-700",
};

export function ConciergeBackofficeClient() {
  const [demandes, setDemandes] = useState<DemandeDto[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<DemandeDto | null>(null);
  const [quote, setQuote] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/superadmin/concierge");
    const data = await res.json();
    setLoading(false);
    if (res.ok) setDemandes(data.demandes);
    else toast.error(data.error ?? "Erreur de chargement");
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(async () => {
      const res = await fetch("/api/superadmin/concierge");
      if (!res.ok) return;
      const data = await res.json();
      const fresh = (data.demandes as DemandeDto[]).find((d) => d.id === active.id);
      if (fresh) {
        setActive(fresh);
        setDemandes(data.demandes);
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(id: string, action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    const res = await fetch("/api/superadmin/concierge", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, ...extra }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      toast.error(data.error ?? "Action impossible");
      return;
    }
    const labels: Record<string, string> = {
      start: "Demande prise en charge — le résident est notifié.",
      quote: `Devis de ${Number(extra.prixPropose).toLocaleString("fr-FR")} FCFA envoyé au résident.`,
      complete: "Demande marquée terminée.",
      cancel: "Demande annulée.",
      message: "Message envoyé au résident.",
    };
    toast.success(labels[action] ?? "Action effectuée.");
    await load();
    if (active?.id === id) {
      const fresh = demandes.find((d) => d.id === id);
      if (fresh) setActive({ ...fresh, statut: data.statut ?? fresh.statut });
    }
  }

  async function sendMessage() {
    if (!active || !reply.trim()) return;
    await act(active.id, "message", { content: reply.trim() });
    setReply("");
    const fresh = await fetch("/api/superadmin/concierge").then((r) => r.json());
    const updated = (fresh.demandes as DemandeDto[]).find((d) => d.id === active.id);
    if (updated) setActive(updated);
  }

  const filtered = filter === "ALL" ? demandes : demandes.filter((d) => d.statut === filter);
  const counts = {
    RECUE: demandes.filter((d) => d.statut === "RECUE").length,
    EN_COURS: demandes.filter((d) => d.statut === "EN_COURS").length,
    DEVIS_PROPOSE: demandes.filter((d) => d.statut === "DEVIS_PROPOSE").length,
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Crown className="h-6 w-6 text-amber-500" /> Conciergerie — back-office
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {counts.RECUE} reçue{counts.RECUE > 1 ? "s" : ""} · {counts.EN_COURS} en cours · {counts.DEVIS_PROPOSE} devis en attente de paiement
          </p>
        </div>
        <Select value={filter} onValueChange={setFilter}>
          <SelectTrigger className="w-full sm:w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Toutes les demandes</SelectItem>
            {Object.entries(CONCIERGE_STATUS_LABELS).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && filtered.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">Aucune demande conciergerie pour ce filtre.</Card>
      )}

      {filtered.map((d) => (
        <Card key={d.id}>
          <CardContent className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {d.category ? CONCIERGE_CATEGORY_LABELS[d.category] : "Demande libre"}
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUT_CLASSES[d.statut])}>
                    {CONCIERGE_STATUS_LABELS[d.statut]}
                  </span>
                  {d.paye && (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                      Payée {(d.prixPropose ?? 0).toLocaleString("fr-FR")} FCFA
                    </span>
                  )}
                </p>
                <p className="mt-1 text-sm">{d.description}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {d.logementName} · {d.authorName} · {formatPhone(d.authorPhone)} · {formatDateTime(d.createdAt)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => { setActive(d); setQuote(d.prixPropose ? String(d.prixPropose) : ""); }}>
                Traiter
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}

      {/* Traitement */}
      <Dialog open={active !== null} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
          {active && (
            <>
              <DialogHeader>
                <DialogTitle>{active.category ? CONCIERGE_CATEGORY_LABELS[active.category] : "Demande libre"}</DialogTitle>
                <DialogDescription>
                  {active.logementName} · {active.authorName} — statut : {CONCIERGE_STATUS_LABELS[active.statut]}
                </DialogDescription>
              </DialogHeader>
              <div className="flex-1 space-y-2.5 overflow-y-auto rounded-xl border bg-muted/30 p-3" style={{ minHeight: 160 }}>
                <p className="rounded-xl bg-white p-3 text-sm shadow-sm">{active.description}</p>
                {active.messages.map((m) => (
                  <p
                    key={m.id}
                    className={cn(
                      "max-w-[85%] rounded-xl p-3 text-sm shadow-sm",
                      m.senderRole === "CONCIERGE" ? "bg-emerald-700 text-white" : "bg-white"
                    )}
                  >
                    {m.content}
                    <span className={cn("mt-1 block text-[10px]", m.senderRole === "CONCIERGE" ? "text-emerald-200" : "text-muted-foreground")}>
                      {m.senderName} · {formatDateTime(m.createdAt)}
                    </span>
                  </p>
                ))}
              </div>

              <div className="flex gap-2">
                <Textarea
                  rows={2}
                  placeholder="Message au résident…"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  className="flex-1"
                />
                <Button size="icon" className="shrink-0 self-end bg-emerald-600 text-white hover:bg-emerald-700" onClick={sendMessage} disabled={busy || !reply.trim()}>
                  <Send className="h-4 w-4" />
                </Button>
              </div>

              {["RECUE", "EN_COURS"].includes(active.statut) && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <Button
                      className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700"
                      disabled={busy}
                      onClick={() => act(active.id, "start")}
                    >
                      {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Prendre en charge
                    </Button>
                    <Button variant="outline" className="flex-1 text-red-600 hover:bg-red-50" disabled={busy} onClick={() => act(active.id, "cancel")}>
                      Annuler la demande
                    </Button>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="quote">Devis (FCFA)</Label>
                      <Input id="quote" type="number" min="500" step="500" value={quote} onChange={(e) => setQuote(e.target.value)} />
                    </div>
                    <Button
                      className="bg-purple-700 text-white hover:bg-purple-800"
                      disabled={busy || !quote}
                      onClick={() => act(active.id, "quote", { prixPropose: Number(quote) })}
                    >
                      <Wallet className="mr-1.5 h-4 w-4" /> Proposer le devis
                    </Button>
                  </div>
                </div>
              )}

              {active.statut === "VALIDEE" && (
                <Button className="w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy} onClick={() => act(active.id, "complete")}>
                  Marquer terminée
                </Button>
              )}
              {active.statut === "DEVIS_PROPOSE" && (
                <p className="rounded-lg bg-purple-50 p-2.5 text-center text-xs text-purple-900">
                  Devis de {(active.prixPropose ?? 0).toLocaleString("fr-FR")} FCFA en attente de validation / paiement par le résident.
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setActive(null)}>Fermer</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
