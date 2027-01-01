"use client";

// ─────────────────────────────────────────────────────────────
// Carte caméléon — actions client (SANS authentification, aucun compte à créer) :
// - MODE CAMÉLÉON : WhatsApp + téléphone DIRECTS (parent autorisé ou école) et
//   partage VOLONTAIRE de position → alerte immédiate aux parents + école.
// - MODE NORMAL : « Signaler un problème » en 1 clic (texte, vocal, position).
// - MODE SECOURS : contacts de récupération habituels (WhatsApp prérempli).
// La géolocalisation n'est JAMAIS déclenchée silencieusement : l'utilisateur
// doit appuyer sur le bouton et donner son accord.
// ─────────────────────────────────────────────────────────────
import { useRef, useState } from "react";
import { Loader2, MapPin, MessageCircle, Mic, Navigation, Phone, Send, Square, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type TuteurSecours = { name: string; phone: string; relation: string };

const MESSAGE_PREREMPLI =
  "Bonjour, j'ai votre enfant avec moi et je souhaite vous contacter pour vous informer de sa situation. Merci de me rappeler dès que possible.";

function whatsappHref(phone: string, message: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}

type Props = {
  primary: string;
  /** Parent désigné en mode caméléon (autorisation explicite) sinon null. */
  urgenceContact: TuteurSecours | null;
  schoolPhone: string | null;
  schoolName: string;
  code: string;
  /** Mode normal : afficher le bouton « Signaler un problème ». */
  signaler?: boolean;
  /** Mode secours : contacts de récupération habituels. */
  secours?: TuteurSecours[];
};

export default function CarteActions({ primary, urgenceContact, schoolPhone, schoolName, code, signaler, secours }: Props) {
  const [locating, setLocating] = useState(false);
  const [position, setPosition] = useState<{ lat: number; lng: number; accuracy: number } | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [positionSent, setPositionSent] = useState(false);

  const [signalerOpen, setSignalerOpen] = useState(false);
  const [signalerMsg, setSignalerMsg] = useState("");
  const [signalerSending, setSignalerSending] = useState(false);
  const [signalerSent, setSignalerSent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  // refs d'enregistrement
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const message = position
    ? `${MESSAGE_PREREMPLI}\n\nMa position actuelle : https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`
    : MESSAGE_PREREMPLI;

  function capturerPosition(onOk: (lat: number, lng: number) => void) {
    if (!("geolocation" in navigator)) {
      setGeoError("La géolocalisation n'est pas disponible sur cet appareil.");
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onOk(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Position refusée. Vous pouvez toujours contacter par téléphone ou WhatsApp."
            : "Position indisponible pour le moment."
        );
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }
    );
  }

  /** Mode caméléon : la position partagée alerte immédiatement parents + école. */
  function partagerPositionUrgence() {
    capturerPosition(async (lat, lng) => {
      setPosition({ lat, lng, accuracy: 0 });
      try {
        const res = await fetch("/api/school/carte/position", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, lat, lng }),
        });
        if (res.ok) {
          setPositionSent(true);
        } else {
          setGeoError("Position transmise mais accusé non reçu — les parents ont déjà été alertés par le scan.");
        }
      } catch {
        setGeoError("Réseau indisponible — appelez directement les parents.");
      }
    });
  }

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
            mr.state === "recording" && mr.stop();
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
    recorder?.state === "recording" && recorder.stop();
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
      const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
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
      {/* ── MODE CAMÉLÉON : contact direct ── */}
      {urgenceContact ? (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <p className="text-base font-bold text-[#1C1917]">{urgenceContact.name}</p>
          <p className="text-sm text-[#78716C]">{urgenceContact.relation} de l&apos;élève — contact direct</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={whatsappHref(urgenceContact.phone, message)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#14532D] text-sm font-semibold text-white transition-colors hover:bg-[#0F3D22]"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              WhatsApp
            </a>
            <a
              href={`tel:${urgenceContact.phone}`}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition-colors hover:bg-[#F5F0E8]"
              style={{ borderColor: primary, color: primary }}
            >
              <Phone className="size-4" aria-hidden="true" />
              Téléphone
            </a>
          </div>
        </div>
      ) : schoolPhone ? (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <p className="text-sm font-bold text-[#1C1917]">{schoolName} — contact direct</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={`https://wa.me/${schoolPhone.replace(/\D/g, "")}?text=${encodeURIComponent(MESSAGE_PREREMPLI)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#14532D] text-sm font-semibold text-white transition-colors hover:bg-[#0F3D22]"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              WhatsApp école
            </a>
            <a
              href={`tel:${schoolPhone}`}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition-colors hover:bg-[#F5F0E8]"
              style={{ borderColor: primary, color: primary }}
            >
              <Phone className="size-4" aria-hidden="true" />
              Téléphone
            </a>
          </div>
        </div>
      ) : null}

      {/* Partage volontaire de position (caméléon + secours) */}
      {urgenceContact || secours ? (
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <p className="flex items-center gap-2 text-sm font-bold text-[#1C1917]">
            <Navigation className="size-4" aria-hidden="true" />
            Partagez ma position
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#78716C]">
            Sur votre accord uniquement : votre position alerte immédiatement les parents et l&apos;école avec le lieu où
            se trouve l&apos;enfant. Aucune position n&apos;est transmise sans votre action explicite.
          </p>
          {positionSent ? (
            <p className="mt-3 rounded-xl bg-white p-3 text-sm font-semibold text-[#14532D]">
              Position transmise — les parents et l&apos;école viennent de la recevoir. Merci de rester avec l&apos;enfant.
            </p>
          ) : position ? (
            <div className="mt-3 rounded-xl bg-white p-3 text-sm">
              <p className="flex items-center gap-2 font-semibold text-[#14532D]">
                <MapPin className="size-4" aria-hidden="true" />
                Position capturée
              </p>
              <a
                href={`https://maps.google.com/?q=${position.lat.toFixed(5)},${position.lng.toFixed(5)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block break-all text-xs font-medium text-[#14532D] underline"
              >
                https://maps.google.com/?q={position.lat.toFixed(5)},{position.lng.toFixed(5)}
              </a>
            </div>
          ) : (
            <button
              type="button"
              onClick={partagerPositionUrgence}
              disabled={locating}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#14532D] text-sm font-semibold text-white transition-colors hover:bg-[#0F3D22] disabled:opacity-60"
            >
              {locating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
              {locating ? "Capture de la position…" : "Partager ma position maintenant"}
            </button>
          )}
          {geoError ? <p className="mt-2 text-xs font-medium text-[#DC2626]">{geoError}</p> : null}
        </div>
      ) : null}

      {/* ── MODE SECOURS : contacts de récupération ── */}
      {secours && secours.length > 0 ? (
        <div className="space-y-3">
          <p className="text-center text-sm font-bold text-[#1C1917]">Personnes autorisées à récupérer l&apos;enfant</p>
          {secours.map((t) => (
            <div key={t.phone} className="rounded-2xl border border-[#E7DFD3] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
              <p className="text-base font-bold text-[#1C1917]">{t.name}</p>
              <p className="text-sm text-[#78716C]">{t.relation} de l&apos;élève</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={whatsappHref(t.phone, message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#14532D] text-sm font-semibold text-white transition-colors hover:bg-[#0F3D22]"
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  WhatsApp
                </a>
                <a
                  href={`tel:${t.phone}`}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border-2 text-sm font-bold transition-colors hover:bg-[#F5F0E8]"
                  style={{ borderColor: primary, color: primary }}
                >
                  <Phone className="size-4" aria-hidden="true" />
                  Appeler
                </a>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* ── MODE NORMAL : « Signaler un problème » en 1 clic ── */}
      {signaler ? (
        <div className="rounded-2xl border border-[#D97706] bg-[#FEF3C7] p-4">
          {signalerSent ? (
            <p className="text-sm font-bold text-[#14532D]">
              Signalement envoyé à l&apos;école et aux parents. Merci de rester avec l&apos;enfant si possible.
            </p>
          ) : !signalerOpen ? (
            <button
              type="button"
              onClick={() => setSignalerOpen(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#D97706] text-sm font-semibold text-white transition-colors hover:bg-[#B45309]"
            >
              <Siren className="size-4" aria-hidden="true" />
              Signaler un problème
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#D97706]">Signaler un problème — sans appeler</p>
              <Textarea
                value={signalerMsg}
                onChange={(e) => setSignalerMsg(e.target.value)}
                placeholder="Décrivez brièvement la situation (facultatif)…"
                rows={2}
                className="border-[#D97706]/30 bg-white"
              />
              {recording ? (
                <Button type="button" variant="destructive" className="h-10 w-full" onClick={stopRecord}>
                  <Square className="size-4" aria-hidden="true" />
                  Arrêter le vocal ({recordSec} s)
                </Button>
              ) : (
                <Button type="button" variant="outline" className="h-10 w-full border-[#D97706]/30 bg-white" onClick={() => void startRecord()} disabled={Boolean(audioBlob)}>
                  <Mic className="size-4 text-[#D97706]" aria-hidden="true" />
                  {audioBlob ? "Vocal joint" : "Ajouter un message vocal"}
                </Button>
              )}
              {audioBlob ? <audio controls src={URL.createObjectURL(audioBlob)} className="h-9 w-full" aria-label="Votre vocal" /> : null}
              <Button
                type="button"
                className="h-11 w-full bg-[#D97706] text-white hover:bg-[#B45309]"
                disabled={signalerSending}
                onClick={() => void envoyerSignalement(true)}
              >
                {signalerSending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
                Envoyer à l&apos;école et aux parents
              </Button>
              <p className="text-xs text-[#D97706]">
                Votre position est partagée avec l&apos;alerte uniquement si votre navigateur l&apos;autorise — jamais sans votre accord.
              </p>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
