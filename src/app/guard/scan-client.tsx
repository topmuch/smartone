"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Html5Qrcode } from "html5-qrcode";
import type { ScanResult } from "@/lib/scan";
import { buildVoiceGreeting, speakFrench } from "@/lib/speech";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { cn, formatTime, timeAgo } from "@/lib/utils";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Clock,
  Home,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  ScanLine,
  ScanSearch,
  ShieldCheck,
  ShieldX,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { GuardScanDto } from "@/app/guard/types";

type Direction = "ENTRY" | "EXIT";

const SCAN_THROTTLE_MS = 2500;

const DIRECTION_LABELS: Record<Direction, string> = { ENTRY: "Entrée", EXIT: "Sortie" };

type ScanApiResponse = { result?: ScanResult; error?: string };
type HistoryApiResponse = { scans?: GuardScanDto[]; error?: string };

/** Message d'erreur caméra lisible selon l'exception navigateur. */
function cameraErrorText(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || /permission/i.test(message)) {
    return "Accès caméra refusé. Autorisez la caméra dans les réglages du navigateur, puis réessayez.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || /no camera|not found/i.test(message)) {
    return "Aucune caméra détectée sur cet appareil.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "La caméra est déjà utilisée par une autre application.";
  }
  return "Impossible d’activer la caméra. Utilisez la saisie manuelle ci-dessous.";
}

/** Bip court via Web Audio (silencieux si l'audio est indisponible). */
function playTone(frequency: number, durationMs: number, type: OscillatorType = "sine") {
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(now + durationMs / 1000);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // L'audio n'est pas disponible : on ignore silencieusement.
  }
}

/** Écran plein-page du résultat de scan (autorisé / refusé / expiré). */
function ResultScreen({
  result,
  onClose,
  voiceEnabled,
}: {
  result: ScanResult;
  onClose: () => void;
  voiceEnabled: boolean;
}) {
  const feedbackDoneRef = useRef(false);

  const theme =
    result.status === "AUTHORIZED"
      ? {
          wrap: "border-emerald-500 bg-emerald-50",
          iconWrap: "bg-emerald-600",
          title: "text-emerald-800",
          titleText: "Accès autorisé",
          Icon: ShieldCheck,
        }
      : result.status === "DENIED"
        ? {
            wrap: "border-red-500 bg-red-50",
            iconWrap: "bg-red-600",
            title: "text-red-800",
            titleText: "Accès refusé",
            Icon: ShieldX,
          }
        : {
            wrap: "border-amber-500 bg-amber-50",
            iconWrap: "bg-amber-500",
            title: "text-amber-800",
            titleText: "QR expiré",
            Icon: Clock,
          };

  useEffect(() => {
    if (feedbackDoneRef.current) return;
    feedbackDoneRef.current = true;
    if (result.status === "AUTHORIZED") {
      navigator.vibrate?.([100, 50, 100]);
      playTone(880, 140);
      window.setTimeout(() => playTone(1175, 180), 160);
    } else if (result.status === "DENIED") {
      navigator.vibrate?.(300);
      playTone(220, 320, "square");
    } else {
      navigator.vibrate?.(180);
      playTone(660, 200);
    }
    // Accueil vocal féminin après le bip (légère pause pour laisser le ton passer).
    if (voiceEnabled) {
      window.setTimeout(() => speakFrench(buildVoiceGreeting(result)), 420);
    }
  }, [result, voiceEnabled]);

  const isEntry = result.direction === "ENTRY";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Résultat du scan"
    >
      <style>{`@keyframes guardPop { from { opacity: 0; transform: scale(0.92) translateY(14px); } to { opacity: 1; transform: scale(1) translateY(0); } }`}</style>
      <div
        className={cn(
          "w-full max-w-md rounded-2xl border-2 p-6 shadow-2xl",
          theme.wrap,
          "guard-result-card"
        )}
        style={{ animation: "guardPop 220ms ease-out" }}
      >
        <div className="flex flex-col items-center">
          <span
            className={cn(
              "flex h-16 w-16 items-center justify-center rounded-full text-white shadow-md",
              theme.iconWrap
            )}
          >
            <theme.Icon className="h-9 w-9" aria-hidden="true" />
          </span>
          <p
            className={cn(
              "mt-3 text-center text-xl font-extrabold uppercase tracking-widest",
              theme.title
            )}
          >
            {theme.titleText}
          </p>
          <p className="mt-2 text-center text-3xl font-bold leading-tight text-stone-900">
            {result.personName}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {result.kind !== "unknown" ? (
              result.memberTypeLabel ? (
                <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">
                  {result.memberTypeLabel}
                </Badge>
              ) : (
                <StatusBadge status={result.personType} />
              )
            ) : null}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-stone-700">
              {isEntry ? (
                <LogIn className="size-3.5" aria-hidden="true" />
              ) : (
                <LogOut className="size-3.5" aria-hidden="true" />
              )}
              {DIRECTION_LABELS[result.direction]} · {formatTime(result.time)}
            </span>
          </div>

          <div className="mt-4 w-full space-y-1 rounded-xl bg-white/70 p-3 text-center ring-1 ring-black/5">
            <p className="flex items-center justify-center gap-1.5 text-sm text-stone-700">
              <Home className="size-4 shrink-0 text-stone-400" aria-hidden="true" />
              <span>
                Destination : <span className="font-bold text-stone-900">{result.logementName}</span>
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              {result.residenceName} · {result.neighborhood}
            </p>
          </div>

          {result.reason ? (
            <p
              className={cn(
                "mt-3 text-center",
                result.status === "DENIED"
                  ? "text-base font-semibold text-red-700"
                  : result.status === "EXPIRED"
                    ? "text-sm font-medium text-amber-800"
                    : "text-sm text-stone-600"
              )}
            >
              {result.reason}
            </p>
          ) : null}

          {/* Détails de l'invitation : règle du type, plaque, personnes, véhicule, note,
              téléphone du résident (technicien = appel obligatoire avant d'entrer). */}
          {result.inviteMeta ? (
            <div className="mt-3 w-full space-y-2 rounded-xl bg-white p-3 text-left ring-1 ring-black/5">
              <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
                Invitation {result.inviteMeta.typeLabel}
                {result.inviteMeta.codeSecoursUsed ? " · code de secours" : ""}
              </p>
              <p className="text-xs leading-snug text-stone-700">{result.inviteMeta.accessRule}</p>
              {result.inviteMeta.plateMissing ? (
                <p className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-800">
                  ⚠️ Plaque à vérifier à l&apos;entrée — accès véhicule activé sans plaque enregistrée.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-700">
                {result.inviteMeta.plate ? (
                  <span>
                    Plaque : <span className="font-bold">{result.inviteMeta.plate}</span>
                  </span>
                ) : null}
                {result.inviteMeta.persons > 1 ? (
                  <span>
                    Personnes : <span className="font-bold">{result.inviteMeta.persons}</span>
                  </span>
                ) : null}
                <span>
                  Véhicule : <span className="font-bold">{result.inviteMeta.vehicleAccess ? "Oui" : "Non"}</span>
                </span>
                {result.inviteMeta.entryAt && !result.inviteMeta.exitAt ? (
                  <span className="font-semibold text-emerald-700">Entré à {formatTime(result.inviteMeta.entryAt)}</span>
                ) : null}
                {result.inviteMeta.exitAt ? (
                  <span className="text-stone-500">Sorti à {formatTime(result.inviteMeta.exitAt)}</span>
                ) : null}
              </div>
              {result.inviteMeta.note ? (
                <p className="rounded-lg bg-stone-50 px-2.5 py-1.5 text-xs italic text-stone-600">Note : {result.inviteMeta.note}</p>
              ) : null}
              {result.inviteMeta.requireCallResident ? (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2">
                  <p className="text-xs font-bold text-amber-900">
                    ⚠️ Appelez le résident AVANT de laisser entrer ce technicien.
                  </p>
                  {result.inviteMeta.hostPhone ? (
                    <a
                      href={`tel:${result.inviteMeta.hostPhone}`}
                      className="mt-1.5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white"
                    >
                      Appeler {result.inviteMeta.hostName ?? "le résident"} — {result.inviteMeta.hostPhone}
                    </a>
                  ) : (
                    <p className="mt-1 text-xs text-amber-800">Numéro du résident indisponible — contactez le syndic.</p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {result.alerts && result.alerts.length > 0 ? (
            <ul className="mt-3 w-full space-y-2">
              {result.alerts.map((alert) => (
                <li
                  key={alert}
                  className="flex items-start gap-2 rounded-lg bg-amber-100 p-3 text-left text-sm font-medium text-amber-900"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span>{alert}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <Button type="button" onClick={onClose} className="mt-5 h-12 w-full text-base font-bold">
            <RotateCcw className="size-4" aria-hidden="true" />
            Nouveau scan
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Écran scanner : caméra html5-qrcode + saisie manuelle + derniers scans. */
export default function ScanClient({ residenceName, residenceLogo }: { residenceName: string; residenceLogo?: string | null }) {
  const [direction, setDirection] = useState<Direction>("ENTRY");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [recent, setRecent] = useState<GuardScanDto[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanAtRef = useRef(0);
  const resultOpenRef = useRef(false);
  const submittingRef = useRef(false);
  const unmountedRef = useRef(false);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const submitScanRef = useRef<(code: string) => void>(() => undefined);
  const handleDecodeRef = useRef<(text: string) => void>(() => undefined);

  const refreshRecent = useCallback(async () => {
    setRecentLoading(true);
    try {
      const res = await fetch("/api/guard/history?limit=5");
      const data = (await res.json().catch(() => null)) as HistoryApiResponse | null;
      if (res.ok && data?.scans) setRecent(data.scans);
    } catch {
      // Rafraîchissement silencieux : la liste sera mise à jour au prochain scan.
    } finally {
      if (!unmountedRef.current) setRecentLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshRecent();
  }, [refreshRecent]);

  // Assistant vocal : préférence conservée sur l'appareil du gardien.
  useEffect(() => {
    const saved = window.localStorage.getItem("smartone-voice");
    if (saved === "off") setVoiceEnabled(false);
    // Précharge la liste des voix (async sur Chrome — évite la première voix par défaut).
    window.speechSynthesis?.getVoices();
  }, []);

  function toggleVoice() {
    setVoiceEnabled((prev) => {
      const next = !prev;
      window.localStorage.setItem("smartone-voice", next ? "on" : "off");
      if (next) {
        // Le premier utterance doit suivre un geste utilisateur (iOS/Chrome) — on prime ici.
        speakFrench("Assistant vocal activé. Bienvenue !");
      } else {
        window.speechSynthesis?.cancel();
      }
      return next;
    });
  }

  // Nettoyage caméra au démontage (protégé contre les setState après unmount).
  useEffect(() => {
    // Réinitialisé au montage pour survivre au double-montage du StrictMode en dev.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => undefined);
      }
    };
  }, []);

  const submitScan = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) {
        toast.error("Saisissez un code à vérifier.");
        return;
      }
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
        const res = await fetch("/api/guard/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, direction }),
        });
        const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
        if (!res.ok || !data?.result) {
          toast.error(data?.error ?? "Erreur lors de la vérification du code.");
          return;
        }
        lastScanAtRef.current = Date.now();
        setResult(data.result);
        resultOpenRef.current = true;
        void refreshRecent();
      } catch {
        toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
      } finally {
        submittingRef.current = false;
        if (!unmountedRef.current) setSubmitting(false);
      }
    },
    [direction, refreshRecent]
  );

  // Dernière version de submitScan accessible depuis le callback caméra (évite le stale closure).
  useEffect(() => {
    submitScanRef.current = (code: string) => {
      void submitScan(code);
    };
  }, [submitScan]);

  const handleDecode = useCallback((decodedText: string) => {
    const now = Date.now();
    if (now - lastScanAtRef.current < SCAN_THROTTLE_MS) return;
    if (resultOpenRef.current || submittingRef.current) return;
    lastScanAtRef.current = now;
    submitScanRef.current(decodedText);
  }, []);

  useEffect(() => {
    handleDecodeRef.current = handleDecode;
  }, [handleDecode]);

  const startCamera = useCallback(async () => {
    if (scannerRef.current) return;
    setCameraError(null);
    setCameraStarting(true);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("guard-reader", { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText: string) => handleDecodeRef.current(decodedText),
        () => undefined
      );
      if (unmountedRef.current || scannerRef.current !== scanner) {
        // Démontage ou arrêt demandé pendant le démarrage : on libère la caméra.
        await scanner.stop().catch(() => undefined);
        scanner.clear();
        if (scannerRef.current === scanner) scannerRef.current = null;
        return;
      }
      setCameraActive(true);
    } catch (err) {
      scannerRef.current = null;
      if (!unmountedRef.current) setCameraError(cameraErrorText(err));
    } finally {
      if (!unmountedRef.current) setCameraStarting(false);
    }
  }, []);

  const stopCamera = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    setCameraActive(false);
    if (!scanner) return;
    try {
      await scanner.stop();
      scanner.clear();
    } catch {
      // La caméra était déjà arrêtée.
    }
  }, []);

  const closeResult = useCallback(() => {
    setResult(null);
    resultOpenRef.current = false;
    window.setTimeout(() => manualInputRef.current?.focus(), 60);
  }, []);

  return (
    <div className="space-y-4">
      {/* Logo de la résidence — défini par le syndic dans Paramètres */}
      <div className="flex items-center gap-3 rounded-xl border bg-white p-3">
        {residenceLogo ? (
          <img src={residenceLogo} alt={`Logo ${residenceName}`} className="size-12 rounded-lg object-cover ring-1 ring-stone-200" />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-lg bg-emerald-950 text-sm font-bold text-emerald-100">
            {residenceName.slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-stone-400">Guérite</p>
          <p className="truncate text-sm font-bold text-stone-800">{residenceName}</p>
        </div>
      </div>

      {/* Sélecteur de sens du passage */}
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Sens du passage">
        <button
          type="button"
          onClick={() => setDirection("ENTRY")}
          aria-pressed={direction === "ENTRY"}
          className={cn(
            "flex h-14 items-center justify-center gap-2 rounded-xl border text-base font-semibold transition-colors",
            direction === "ENTRY"
              ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
          )}
        >
          <LogIn className="size-5" aria-hidden="true" />
          Entrée
        </button>
        <button
          type="button"
          onClick={() => setDirection("EXIT")}
          aria-pressed={direction === "EXIT"}
          className={cn(
            "flex h-14 items-center justify-center gap-2 rounded-xl border text-base font-semibold transition-colors",
            direction === "EXIT"
              ? "border-stone-700 bg-stone-700 text-white shadow-sm"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
          )}
        >
          <LogOut className="size-5" aria-hidden="true" />
          Sortie
        </button>
      </div>

      {/* Zone caméra */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#052a1f]">
            <div
              id="guard-reader"
              className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
            />
            {!cameraActive ? (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#052a1f] p-5 text-center">
                {cameraStarting ? (
                  <>
                    <Loader2 className="size-8 animate-spin text-emerald-400" aria-hidden="true" />
                    <p className="text-sm font-medium text-emerald-100/80">Démarrage de la caméra…</p>
                  </>
                ) : cameraError ? (
                  <>
                    <AlertTriangle className="size-8 text-amber-400" aria-hidden="true" />
                    <p className="max-w-xs text-sm font-medium text-stone-200">{cameraError}</p>
                    <Button
                      type="button"
                      onClick={() => void startCamera()}
                      className="h-11 px-5 font-semibold"
                    >
                      <Camera className="size-4" aria-hidden="true" />
                      Réessayer
                    </Button>
                  </>
                ) : (
                  <>
                    <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-400/10">
                      <ScanLine className="size-8 text-emerald-400" aria-hidden="true" />
                    </span>
                    <p className="max-w-xs text-sm text-emerald-100/80">
                      Présentez le QR du résident ou le code d’invitation devant la caméra.
                    </p>
                    <Button
                      type="button"
                      onClick={() => void startCamera()}
                      className="h-12 px-6 text-base font-semibold"
                    >
                      <Camera className="size-5" aria-hidden="true" />
                      Activer la caméra
                    </Button>
                  </>
                )}
              </div>
            ) : null}
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
              {cameraActive
                ? "Caméra active — visez le QR code"
                : `Caméra désactivée · ${residenceName}`}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={toggleVoice}
                aria-pressed={voiceEnabled}
                aria-label={voiceEnabled ? "Désactiver l'assistant vocal" : "Activer l'assistant vocal"}
                className={cn(
                  "h-11 px-3 font-semibold",
                  voiceEnabled && "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                )}
              >
                {voiceEnabled ? (
                  <>
                    <Volume2 className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Voix</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Voix</span>
                  </>
                )}
              </Button>
              {cameraActive ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void stopCamera()}
                  className="h-11 px-4 font-semibold"
                >
                  <CameraOff className="size-4" aria-hidden="true" />
                  Arrêter la caméra
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Saisie manuelle */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void submitScan(manualCode);
            }}
          >
            <Input
              ref={manualInputRef}
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="INV-XXXXXX, code QR collé ou code de secours à 6 chiffres"
              aria-label="Code d’invitation, contenu du QR ou code de secours"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              className="h-12 flex-1 text-base"
            />
            <Button
              type="submit"
              disabled={submitting || manualCode.trim().length === 0}
              className="h-12 px-6 text-base font-semibold"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ScanSearch className="size-4" aria-hidden="true" />
              )}
              Vérifier
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">
            L’invité peut présenter son QR, son code papier (INV-…) ou son code de secours à 6 chiffres — saisissez-le ou collez-le ici.
          </p>
        </CardContent>
      </Card>

      {/* Derniers scans */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-stone-900">Derniers scans</h2>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => void refreshRecent()}
              aria-label="Rafraîchir la liste des derniers scans"
              className="size-9"
            >
              <RefreshCw className={cn("size-4", recentLoading && "animate-spin")} aria-hidden="true" />
            </Button>
          </div>
          {recentLoading && recent.length === 0 ? (
            <div className="mt-1 space-y-2">
              {[0, 1, 2].map((index) => (
                <div key={index} className="h-12 animate-pulse rounded-lg bg-stone-100" />
              ))}
            </div>
          ) : recent.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-stone-200 p-4 text-center text-sm text-muted-foreground">
              Aucun scan pour le moment — le premier passage apparaîtra ici.
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-stone-100">
              {recent.map((scan) => (
                <li key={scan.id} className="flex items-center gap-3 py-2.5">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-full",
                      scan.direction === "ENTRY"
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-stone-200 text-stone-600"
                    )}
                  >
                    {scan.direction === "ENTRY" ? (
                      <LogIn className="size-4" aria-hidden="true" />
                    ) : (
                      <LogOut className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900">{scan.personName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {scan.logementName} · {timeAgo(scan.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={scan.result} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Résultat plein écran */}
      {result ? <ResultScreen result={result} onClose={closeResult} voiceEnabled={voiceEnabled} /> : null}
    </div>
  );
}
