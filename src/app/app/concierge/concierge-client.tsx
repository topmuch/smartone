"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Car,
  Crown,
  Flower2,
  Lightbulb,
  MessageSquarePlus,
  Mic,
  Plus,
  Send,
  Shirt,
  Ticket,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CONCIERGE_CATEGORY_LABELS, CONCIERGE_CATEGORIES, CONCIERGE_STATUS_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";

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
  messageCount: number;
  lastMessage: { content: string; senderRole: string; createdAt: string } | null;
};

type MessageDto = {
  id: string;
  senderRole: string;
  senderName: string;
  content: string;
  createdAt: string;
};

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  CHAUFFEUR: Car,
  RESTAURANT: UtensilsIcon,
  FLEURS: Flower2,
  PRESSING: Shirt,
  BILLETS: Ticket,
  AUTRE: Lightbulb,
};

function UtensilsIcon({ className }: { className?: string }) {
  return <span className={cn("inline-block", className)}>🍽️</span>;
}

const STATUT_CLASSES: Record<string, string> = {
  RECUE: "bg-blue-100 text-blue-800",
  EN_COURS: "bg-amber-100 text-amber-800",
  DEVIS_PROPOSE: "bg-purple-100 text-purple-800",
  VALIDEE: "bg-emerald-100 text-emerald-800",
  TERMINEE: "bg-stone-100 text-stone-700",
  ANNULEE: "bg-red-100 text-red-700",
};

export function ConciergeClient() {
  const [demandes, setDemandes] = useState<DemandeDto[]>([]);
  const [premium, setPremium] = useState(true);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ category: "AUTRE", description: "" });
  const [publishing, setPublishing] = useState(false);
  const [active, setActive] = useState<DemandeDto | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [paying, setPaying] = useState(false);
  const [listening, setListening] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/app/concierge");
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      toast.error(data.error ?? "Erreur de chargement");
      return;
    }
    setDemandes(data.demandes);
    setPremium(data.premium);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Polling du chat + statut quand une demande est ouverte
  useEffect(() => {
    if (!active) return;
    const interval = setInterval(async () => {
      const res = await fetch(`/api/app/concierge/${active.id}`);
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages);
      setActive((prev) => (prev ? { ...prev, ...data.demande } : prev));
    }, 6000);
    return () => clearInterval(interval);
  }, [active?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function openChat(d: DemandeDto) {
    setActive(d);
    const res = await fetch(`/api/app/concierge/${d.id}`);
    const data = await res.json();
    if (res.ok) {
      setMessages(data.messages);
      setActive({ ...d, ...data.demande });
    }
  }

  function startVoice() {
    const W = window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike; SpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) {
      toast.info("La dictée vocale n'est pas supportée par ce navigateur — écrivez votre demande.");
      return;
    }
    const recognition = new Ctor();
    recognition.lang = "fr-FR";
    recognition.interimResults = false;
    recognition.onresult = (event: SpeechEventLike) => {
      const text = event.results?.[0]?.[0]?.transcript ?? "";
      if (text) setForm((f) => ({ ...f, description: (f.description ? f.description + " " : "") + text }));
      setListening(false);
    };
    recognition.onerror = () => {
      setListening(false);
      toast.error("Dictée interrompue. Réessayez ou écrivez.");
    };
    recognition.onend = () => setListening(false);
    setListening(true);
    recognition.start();
  }

  async function submitDemande() {
    if (form.description.trim().length < 5) {
      toast.error("Décrivez votre demande.");
      return;
    }
    setPublishing(true);
    const res = await fetch("/api/app/concierge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    setPublishing(false);
    if (!res.ok) {
      toast.error(data.error ?? "Envoi impossible");
      return;
    }
    toast.success("Demande envoyée au concierge — vous recevrez un devis dans le chat.");
    setCreateOpen(false);
    setForm({ category: "AUTRE", description: "" });
    await load();
  }

  async function sendReply() {
    if (!active || !reply.trim()) return;
    setSending(true);
    const res = await fetch(`/api/app/concierge/${active.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: reply.trim() }),
    });
    setSending(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error ?? "Envoi impossible");
      return;
    }
    if (res.ok) {
      toast.success("Message envoyé au concierge.");
    }
    setReply("");
    const fresh = await fetch(`/api/app/concierge/${active.id}`).then((r) => r.json());
    if (fresh.ok !== false) setMessages(fresh.messages);
    await load();
  }

  async function payDevis(moyen: "WAVE" | "OM") {
    if (!active) return;
    setPaying(true);
    const res = await fetch(`/api/app/concierge/${active.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "payDevis", moyen }),
    });
    const data = await res.json();
    setPaying(false);
    if (!res.ok) {
      toast.error(data.error ?? "Paiement impossible");
      return;
    }
    // Redirection vers la page de paiement sécurisée de l'opérateur (Wave / Orange Money).
    // La confirmation arrive via le callback SmartOne qui bascule la demande en VALIDEE.
    window.location.href = data.checkoutUrl;
  }

  async function cancelDemande() {
    if (!active) return;
    const res = await fetch(`/api/app/concierge/${active.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error ?? "Annulation impossible");
      return;
    }
    toast.success("Demande annulée.");
    setActive(null);
    await load();
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Crown className="h-6 w-6 text-amber-500" /> Conciergerie
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Vos demandes du quotidien, traitées par un concierge dédié.</p>
        </div>
        <Button className="bg-emerald-600 text-white hover:bg-emerald-700" onClick={() => setCreateOpen(true)} disabled={!premium}>
          <Plus className="mr-1.5 h-4 w-4" /> Demande
        </Button>
      </div>

      {!premium && (
        <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          La conciergerie est un service <b>Premium</b>. Votre résidence n&apos;a pas d&apos;abonnement Premium actif — contactez le
          super-administrateur pour l&apos;activer.
        </Card>
      )}

      {loading && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!loading && demandes.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          Aucune demande pour le moment. Chauffeur aéroport, réservation de resto, fleurs, pressing urgent, billets…
          écrivez ou dictez votre demande.
        </Card>
      )}

      {demandes.map((d) => {
        const Icon = CATEGORY_ICONS[d.category ?? "AUTRE"] ?? Lightbulb;
        return (
          <Card key={d.id} className="cursor-pointer transition-colors hover:bg-muted/40" onClick={() => openChat(d)}>
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {d.category ? CONCIERGE_CATEGORY_LABELS[d.category] : "Demande libre"}
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUT_CLASSES[d.statut])}>
                    {CONCIERGE_STATUS_LABELS[d.statut] ?? d.statut}
                  </span>
                </p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{d.lastMessage?.content ?? d.description}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {formatDateTime(d.updatedAt)} · {d.messageCount} message{d.messageCount > 1 ? "s" : ""}
                  {d.prixPropose != null && !d.paye ? ` · devis ${d.prixPropose.toLocaleString("fr-FR")} FCFA à valider` : ""}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {/* Nouvelle demande */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Nouvelle demande au concierge</DialogTitle>
            <DialogDescription>Écrivez ou dictez votre demande — un devis vous sera proposé dans le chat.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Type de demande</label>
              <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.values(CONCIERGE_CATEGORIES).map((c) => (
                    <SelectItem key={c} value={c}>{CONCIERGE_CATEGORY_LABELS[c]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium">Votre demande</label>
                <Button type="button" size="sm" variant={listening ? "default" : "outline"} onClick={startVoice} disabled={listening}>
                  <Mic className="mr-1.5 h-3.5 w-3.5" /> {listening ? "Écoute…" : "Dicter"}
                </Button>
              </div>
              <Textarea
                rows={4}
                placeholder="Ex : J'ai besoin d'un chauffeur pour l'aéroport samedi 10h, 2 valises."
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
          <Button onClick={submitDemande} disabled={publishing} className="w-full bg-emerald-600 text-white hover:bg-emerald-700">
            <MessageSquarePlus className="mr-1.5 h-4 w-4" /> {publishing ? "Envoi…" : "Envoyer au concierge"}
          </Button>
        </DialogContent>
      </Dialog>

      {/* Chat demande */}
      <Dialog open={active !== null} onOpenChange={(open) => !open && setActive(null)}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
          {active && (
            <>
              <DialogHeader>
                <DialogTitle>{active.category ? CONCIERGE_CATEGORY_LABELS[active.category] : "Demande libre"}</DialogTitle>
                <DialogDescription>Statut : {CONCIERGE_STATUS_LABELS[active.statut] ?? active.statut}</DialogDescription>
              </DialogHeader>
              <div className="flex-1 space-y-2.5 overflow-y-auto rounded-xl border bg-muted/30 p-3" style={{ minHeight: 220 }}>
                <p className="rounded-xl bg-white p-3 text-sm shadow-sm">{active.description}</p>
                {messages.map((m) => (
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
                <div ref={chatEndRef} />
              </div>

              {active.statut === "DEVIS_PROPOSE" && active.prixPropose != null && !active.paye && (
                <div className="space-y-2 rounded-xl border border-purple-300 bg-purple-50 p-3">
                  <p className="text-sm font-semibold text-purple-900">
                    Devis : {active.prixPropose.toLocaleString("fr-FR")} FCFA — validez et payez pour lancer l&apos;exécution.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button className="bg-[#1ce4c3] text-[#03211c] hover:bg-[#17c9ae]" disabled={paying} onClick={() => payDevis("WAVE")}>
                      <Wallet className="mr-1.5 h-4 w-4" /> Wave
                    </Button>
                    <Button className="bg-[#ff7900] text-white hover:bg-[#e66d00]" disabled={paying} onClick={() => payDevis("OM")}>
                      <Wallet className="mr-1.5 h-4 w-4" /> Orange Money
                    </Button>
                  </div>
                </div>
              )}

              {!["TERMINEE", "ANNULEE", "VALIDEE"].includes(active.statut) && (
                <div className="flex gap-2">
                  <Textarea
                    rows={2}
                    placeholder="Répondre au concierge…"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    className="flex-1"
                  />
                  <Button size="icon" className="shrink-0 self-end bg-emerald-600 text-white hover:bg-emerald-700" onClick={sendReply} disabled={sending || !reply.trim()}>
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {["RECUE", "EN_COURS", "DEVIS_PROPOSE"].includes(active.statut) && !active.paye && (
                <Button variant="outline" size="sm" className="text-red-600 hover:bg-red-50" onClick={cancelDemande}>
                  Annuler la demande
                </Button>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  start: () => void;
  onresult: (event: SpeechEventLike) => void;
  onerror: () => void;
  onend: () => void;
};

type SpeechEventLike = {
  results?: { [index: number]: { [index: number]: { transcript: string } } };
};
