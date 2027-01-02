"use client";

// ─────────────────────────────────────────────────────────────
// Carte scolaire — actions client (SANS authentification, aucun compte) :
// - « Signaler un problème » en 1 clic (texte, vocal, position VOLONTAIRE) :
//   bouton SECONDAIRE — fond blanc, bordure et texte orange, jamais plus
//   visible que l'appel de l'école.
// - WhatsApp de l'école en bas : seul le numéro de l'école figure sur la
//   fiche (aucun numéro personnel de parent n'est public) ; le bouton
//   Téléphone du bas est omis car identique à « Appeler l'école » en haut.
// La géolocalisation n'est JAMAIS déclenchée silencieusement : l'utilisateur
// doit appuyer et donner son accord.
// ─────────────────────────────────────────────────────────────
import { useRef, useState } from "react";
import { Loader2, MessageCircle, Mic, Send, Siren, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  schoolName: string;
  /** Numéro public de l'école (WhatsApp + appel). */
  schoolPhone: string | null;
  code: string;
};

const MESSAGE_WHATSAPP =
  "Bonjour, je vous contacte au sujet d'une carte scolaire SmartOne que j'ai trouvée ou scannée.";

export default function CarteActions({ schoolName, schoolPhone, code }: Props) {
  const [signalerOpen, setSignalerOpen] = useState(false);
  const [signalerMsg, setSignalerMsg] = useState("");
  const [signalerSending, setSignalerSending] = useState(false);
  const [signalerSent, setSignalerSent] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  // refs d'enregistrement
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // ── Enregistrement vocal du signalement ──
  async function startRecord() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
      mr.onstop = () => {
        setAudioBlob(new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" }));
        stream.getTracks().forEach((t) => t.stop());
      };
      mr.start();
      setRecorder(mr);
      setRecording(true);
      setRecordSec(0);
      const timer = setInterval(() => {
        setRecordSec((s) => {
          if (s >= 60) {
            clearInterval(timer);
            if (mr.state === "recording") mr.stop();
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setGeoError("Microphone indisponible — le signalement texte reste disponible.");
    }
  }

  function stopRecord() {
    if (recorder?.state === "recording") recorder.stop();
    setRecording(false);
    setRecorder(null);
  }

  async function envoyerSignalement(partagerPos: boolean) {
    setSignalerSending(true);
    try {
      const form = new FormData();
      form.append("code", code);
      if (signalerMsg.trim()) form.append("message", signalerMsg.trim());
      if (audioBlob) form.append("audio", new Blob([audioBlob], { type: "audio/webm" }), "signalement.webm");
      if (partagerPos) {
        await new Promise<void>((resolve) => {
          if (!("geolocation" in navigator)) return resolve();
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              form.append("lat", String(pos.coords.latitude));
              form.append("lng", String(pos.coords.longitude));
              resolve();
            },
            () => resolve(),
            { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
          );
        });
      }
      const res = await fetch("/api/school/carte/signaler", { method: "POST", body: form });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setGeoError(json?.error ?? "Envoi impossible — appelez l'école.");
        return;
      }
      setSignalerSent(true);
      setSignalerMsg("");
      setAudioBlob(null);
    } catch {
      setGeoError("Réseau indisponible — appelez l'école.");
    } finally {
      setSignalerSending(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Signaler un problème — SECONDAIRE : blanc, bordure et texte orange. */}
      {signalerSent ? (
        <p className="rounded-xl border border-[#E7DFD3] bg-white p-4 text-center text-sm font-bold text-[#14532D]">
          Signalement envoyé à l&apos;école et aux parents. Merci de rester avec l&apos;enfant si possible.
        </p>
      ) : !signalerOpen ? (
        <button
          type="button"
          onClick={() => setSignalerOpen(true)}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#D97706] bg-white text-base font-semibold text-[#D97706] transition-colors hover:bg-[#FEF3C7]"
        >
          <Siren className="size-4" aria-hidden="true" />
          Signaler un problème
        </button>
      ) : (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <p className="text-sm font-bold text-[#D97706]">Signaler un problème — sans appeler</p>
          <Textarea
            value={signalerMsg}
            onChange={(e) => setSignalerMsg(e.target.value)}
            placeholder="Décrivez brièvement la situation (facultatif)…"
            rows={2}
            className="mt-2 border-[#D97706]/30 bg-white"
          />
          {recording ? (
            <Button type="button" variant="destructive" className="h-11 w-full" onClick={stopRecord}>
              <Square className="size-4" aria-hidden="true" />
              Arrêter le vocal ({recordSec} s)
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full border-[#D97706]/30 bg-white"
              onClick={() => void startRecord()}
              disabled={Boolean(audioBlob)}
            >
              <Mic className="size-4 text-[#D97706]" aria-hidden="true" />
              {audioBlob ? "Vocal joint" : "Ajouter un message vocal"}
            </Button>
          )}
          {audioBlob ? (
            <audio controls src={URL.createObjectURL(audioBlob)} className="h-9 w-full" aria-label="Votre vocal" />
          ) : null}
          <Button
            type="button"
            className="h-12 w-full bg-[#D97706] text-base font-semibold text-white hover:bg-[#B45309]"
            disabled={signalerSending}
            onClick={() => void envoyerSignalement(true)}
          >
            {signalerSending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="size-4" aria-hidden="true" />
            )}
            Envoyer à l&apos;école et aux parents
          </Button>
          <p className="mt-2 text-xs text-[#78716C]">
            Votre position est partagée avec l&apos;alerte uniquement si votre navigateur l&apos;autorise — jamais sans votre accord.
          </p>
          {geoError ? <p className="mt-2 text-xs font-medium text-[#DC2626]">{geoError}</p> : null}
        </div>
      )}

      {/* WhatsApp de l'école — en bas. Le bouton Téléphone du bas est omis :
          le numéro est identique à « Appeler l'école » en haut de la fiche. */}
      {schoolPhone ? (
        <a
          href={`https://wa.me/${schoolPhone.replace(/\D/g, "")}?text=${encodeURIComponent(MESSAGE_WHATSAPP)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#14532D] bg-white text-base font-semibold text-[#14532D] transition-colors hover:bg-[#DCFCE7]"
        >
          <MessageCircle className="size-5" aria-hidden="true" />
          WhatsApp {schoolName}
        </a>
      ) : null}
    </div>
  );
}
