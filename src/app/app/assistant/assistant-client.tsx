"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, Loader2, Mic, MicOff, Send, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type MessageDto = { id: string; role: string; content: string; action: string | null; createdAt: string };

const QUICK_ACTIONS = [
  "Résume ma journée",
  "Réserve le tennis demain à 18h",
  "Quelle pharmacie est de garde ce soir ?",
  "Trouve un plombier dispo maintenant",
  "Mes factures impayées",
  "Les événements à venir",
];

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

export function AssistantClient() {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState<"fr-FR" | "wo-SN">("fr-FR");
  const [speakReplies, setSpeakReplies] = useState(false);
  const [recognition, setRecognition] = useState<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/app/assistant", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) setMessages(json.messages ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // Reconnaissance vocale réelle (Web Speech API) — français ou wolof
  useEffect(() => {
    const w = window as SpeechWindow;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        inputRef.current?.focus();
      }
    };
    rec.onerror = (event) => {
      toast.error(event.error === "not-allowed" ? "Micro refusé : autorisez le microphone dans le navigateur." : "Erreur du micro : réessayez.");
      setListening(false);
    };
    rec.onend = () => setListening(false);
    setRecognition(rec);
    return () => {
      try {
        rec.stop();
      } catch {
        // déjà arrêté
      }
    };
  }, [lang]);

  function toggleListen() {
    if (!recognition) {
      toast.error("La reconnaissance vocale n'est pas disponible dans ce navigateur (essayez Chrome).");
      return;
    }
    if (listening) {
      recognition.stop();
      setListening(false);
    } else {
      try {
        recognition.start();
        setListening(true);
      } catch {
        toast.error("Impossible de démarrer le micro.");
      }
    }
  }

  function speak(text: string) {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "fr-FR";
      utterance.rate = 1.02;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    }
  }

  async function send(message: string) {
    const text = message.trim();
    if (!text || sending) return;
    setInput("");
    setSending(true);
    const optimistic: MessageDto = {
      id: `tmp-${Date.now()}`,
      role: "USER",
      content: text,
      action: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await fetch("/api/app/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Erreur de l'assistant");
        await load();
        return;
      }
      setMessages((prev) => [...prev.filter((m) => m.id !== optimistic.id), optimistic, { id: `reply-${Date.now()}`, role: "ASSISTANT", content: json.reply, action: json.action, createdAt: new Date().toISOString() }]);
      if (speakReplies) speak(json.reply);
    } finally {
      setSending(false);
    }
  }

  async function clearHistory() {
    const res = await fetch("/api/app/assistant", { method: "DELETE" });
    if (res.ok) {
      setMessages([]);
      toast.success("Conversation effacée");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-stone-900">Assistant IA</h1>
          <p className="text-sm text-stone-500">Il connaît votre résidence : réservations, factures, annonces, services</p>
        </div>
        <Button variant="ghost" size="icon" onClick={clearHistory} aria-label="Effacer la conversation">
          <Eraser className="h-4 w-4" />
        </Button>
      </div>

      <Card>
        <CardContent className="flex max-h-[52vh] min-h-[300px] flex-col gap-2 overflow-y-auto pt-4">
          {messages.length === 0 && (
            <div className="flex flex-col gap-2 py-6 text-center text-sm text-stone-500">
              <p className="font-medium text-stone-700">Essayez :</p>
              <p>« Résume ma journée » — cours, factures, piscine, annonces du syndic</p>
              <p>« Réserve le tennis demain à 18h » — réservation réelle</p>
              <p>« Quelle pharmacie est de garde ce soir ? »</p>
            </div>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={cn(
                "max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line",
                m.role === "USER"
                  ? "self-end bg-emerald-800 text-emerald-50"
                  : "self-start border border-stone-200 bg-white text-stone-800"
              )}
            >
              {m.content}
              {m.role === "ASSISTANT" && (
                <button
                  onClick={() => speak(m.content)}
                  className="mt-1 flex items-center gap-1 text-[11px] text-stone-400 hover:text-emerald-700"
                  aria-label="Lire à voix haute"
                >
                  <Volume2 className="h-3 w-3" /> Écouter
                </button>
              )}
            </div>
          ))}
          {sending && (
            <div className="self-start rounded-2xl border border-stone-200 bg-white px-3 py-2">
              <Loader2 className="h-4 w-4 animate-spin text-stone-400" />
            </div>
          )}
          <div ref={bottomRef} />
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_ACTIONS.map((q) => (
          <button
            key={q}
            onClick={() => send(q)}
            disabled={sending}
            className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex items-end gap-2">
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            size="icon"
            variant={listening ? "destructive" : "outline"}
            onClick={toggleListen}
            aria-label={listening ? "Arrêter l'écoute" : "Commande vocale"}
            className="h-11 w-11"
          >
            {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </Button>
          <button
            onClick={() => setLang(lang === "fr-FR" ? "wo-SN" : "fr-FR")}
            className="text-[10px] font-medium text-stone-500 hover:text-emerald-700"
            aria-label="Changer la langue vocale"
          >
            {lang === "fr-FR" ? "FR" : "WO"}
          </button>
        </div>
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={1}
          placeholder={listening ? "Je vous écoute…" : "Posez votre question ou commandez : « réserve la piscine… »"}
          className="max-h-28 min-h-[44px] flex-1 resize-none rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
        />
        <Button onClick={() => send(input)} disabled={sending || !input.trim()} size="icon" className="h-11 w-11 bg-emerald-800 hover:bg-emerald-900" aria-label="Envoyer">
          {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </Button>
      </div>
      <label className="flex items-center gap-2 text-xs text-stone-500">
        <input type="checkbox" checked={speakReplies} onChange={(e) => setSpeakReplies(e.target.checked)} className="accent-emerald-700" />
        Lire les réponses à voix haute
      </label>
    </div>
  );
}
