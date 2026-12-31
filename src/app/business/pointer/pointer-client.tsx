"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Loader2,
  MapPin,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Store,
  UserRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buildVoiceGreetingBusiness, speakFrench } from "@/lib/speech";
import { cn, formatDate, formatDuree, formatTime } from "@/lib/utils";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";

type BoutiqueResolve = {
  orgId: string;
  uniteId: string;
  uniteName: string;
  code: string | null;
  affected: boolean;
  hasGps: boolean;
  rayonM: number;
};

type PointageReponse =
  | {
      status: "ACCEPTED";
      direction: "ENTRY" | "EXIT";
      heure: string;
      heureIso: string;
      boutique: { name: string };
      retardMinutes: number | null;
      horsHoraire: boolean;
      alerts: string[];
      /** Annonce vocale — nom + civilité du compte employé (Smart Business). */
      personne?: { nom: string; civility: string | null } | null;
    }
  | { status: "REFUSED"; reasonCode: string; reason: string };

type Screen = "loading" | "erreur" | "boutique" | "resultat";

const REASON_LABELS: Record<string, string> = {
  SELFIE_REQUIS: "Selfie manquant",
  GPS_REQUIS: "Position GPS indisponible",
  HORS_ZONE: "Hors de la boutique",
  NON_AFFECTE: "Boutique non autorisée",
  BOUTIQUE_FERMEE: "Boutique fermée (hors horaires)",
};

function geoErrorMessage(code: number): string {
  switch (code) {
    case 1:
      return "Géolocalisation refusée. Autorisez la position dans les réglages du navigateur — elle est obligatoire pour pointer.";
    case 2:
      return "Position indisponible. Vérifiez que le GPS de votre téléphone est actif puis réessayez.";
    case 3:
      return "Le GPS met trop de temps à répondre. Approchez-vous d'une fenêtre ou réessayez.";
    default:
      return "Impossible d'obtenir votre position.";
  }
}

/** Capture une frame de la vidéo → dataURL JPEG compressé (320 px, qualité 0.6). */
function captureSelfie(video: HTMLVideoElement): string | null {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const scale = Math.min(1, 320 / w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1); // miroir : la photo correspond à ce que voit l'employé
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.6);
}

export default function PointerClient({ initialU, initialCode }: { initialU: string | null; initialCode: string | null }) {
  const [screen, setScreen] = useState<Screen>("loading");
  const [erreur, setErreur] = useState<string | null>(null);
  const [boutique, setBoutique] = useState<BoutiqueResolve | null>(null);
  const [result, setResult] = useState<PointageReponse | null>(null);

  // Camera / GPS du dialog de pointage
  const [camOpen, setCamOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [geoStatus, setGeoStatus] = useState<"attente" | "ok" | "erreur">("attente");
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const geoRef = useRef<{ lat: number; lng: number } | null>(null);

  const resolveBoutique = useCallback(async (u: string | null, code: string | null) => {
    setScreen("loading");
    try {
      const params = new URLSearchParams();
      if (u) params.set("u", u);
      if (code) params.set("code", code);
      const res = await fetch(`/api/business/boutique-resolve?${params.toString()}`);
      const json = (await res.json().catch(() => null)) as BoutiqueResolve | { error: string } | null;
      if (!res.ok || !json || "error" in json) {
        setErreur(json && "error" in json ? json.error : "Boutique introuvable — ce QR n'est plus valide.");
        setScreen("erreur");
        return;
      }
      setBoutique(json);
      setScreen("boutique");
    } catch {
      setErreur("Impossible d'identifier la boutique — vérifiez votre connexion puis réouvrez ce QR.");
      setScreen("erreur");
    }
  }, []);

  useEffect(() => {
    void resolveBoutique(initialU, initialCode);
  }, [resolveBoutique, initialU, initialCode]);

  // Annonce vocale du pointage — préférence conservée sur l'appareil de
  // l'employé (même clé que la guérite cité et le poste vigile école).
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  useEffect(() => {
    const saved = window.localStorage.getItem("smartone-voice");
    if (saved === "off") setVoiceEnabled(false);
    window.speechSynthesis?.getVoices();
  }, []);

  function toggleVoice() {
    setVoiceEnabled((prev) => {
      const next = !prev;
      window.localStorage.setItem("smartone-voice", next ? "on" : "off");
      if (next) {
        // La première utterance doit suivre un geste utilisateur (iOS/Chrome).
        speakFrench("Assistant vocal activé. Bonjour !");
      } else {
        window.speechSynthesis?.cancel();
      }
      return next;
    });
  }

  // « Bonjour Madame Niang, bonne journée ! » à l'entrée,
  // « Bonsoir Madame Niang, bonne soirée ! » à la sortie du soir.
  useEffect(() => {
    if (!result || result.status !== "ACCEPTED" || !voiceEnabled) return;
    const nom = result.personne?.nom ?? "";
    const civility = result.personne?.civility ?? null;
    const t = window.setTimeout(() => {
      if (nom) {
        speakFrench(buildVoiceGreetingBusiness({ nom, civility, direction: result.direction }));
      } else {
        const evening = new Date().getHours() >= 18 || new Date().getHours() < 5;
        speakFrench(
          result.direction === "ENTRY"
            ? evening
              ? "Bonsoir !"
              : "Bonjour, bienvenue !"
            : evening
              ? "Bonne soirée !"
              : "Bonne journée !"
        );
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [result, voiceEnabled]);

  // ─── Caméra ──────────────────────────────────────────────────
  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraReady(false);
  }, []);

  useEffect(() => {
    if (!camOpen) {
      stopCamera();
      return;
    }
    let alive = true;
    async function openCamera() {
      setCameraError(null);
      setCameraReady(false);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (!alive) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraReady(true);
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        setCameraError(
          name === "NotAllowedError"
            ? "Accès caméra refusé. Autorisez la caméra dans les réglages du navigateur — le selfie live est obligatoire (anti-triche)."
            : name === "NotFoundError"
              ? "Aucune caméra détectée sur cet appareil."
              : "Impossible d'activer la caméra. Fermez les autres applications qui l'utilisent puis réessayez."
        );
      }
    }
    void openCamera();

    // Géolocalisation en parallèle (requis si la boutique est géolocalisée).
    if (navigator.geolocation) {
      setGeoStatus("attente");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!alive) return;
          geoRef.current = { lat: position.coords.latitude, lng: position.coords.longitude };
          setGeoStatus("ok");
          setGeoMessage(null);
        },
        (error) => {
          if (!alive) return;
          geoRef.current = null;
          setGeoStatus("erreur");
          setGeoMessage(geoErrorMessage(error.code));
        },
        { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }
      );
    } else {
      setGeoStatus("erreur");
      setGeoMessage("La géolocalisation n'est pas disponible sur cet appareil.");
    }

    return () => {
      alive = false;
      stopCamera();
    };
  }, [camOpen, stopCamera]);

  async function submitPointage() {
    if (!boutique || !videoRef.current) return;
    const selfie = captureSelfie(videoRef.current);
    if (!selfie) {
      toast.error("Capture impossible — réouvrez la caméra puis réessayez.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/business/pointage?orgId=${boutique.orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uniteId: boutique.uniteId,
          selfie,
          gpsLat: geoRef.current?.lat,
          gpsLng: geoRef.current?.lng,
        }),
      });
      const json = (await res.json().catch(() => null)) as PointageReponse | { error: string } | null;
      if (!res.ok || !json) {
        toast.error("Pointage impossible — vérifiez la connexion puis réessayez");
        return;
      }
      if ("error" in json) {
        toast.error(json.error);
        return;
      }
      setResult(json);
      setCamOpen(false);
      setScreen("resultat");
    } catch {
      toast.error("Erreur réseau — vérifiez votre connexion puis réessayez");
    } finally {
      setSubmitting(false);
    }
  }

  // ─── Écrans ──────────────────────────────────────────────────

  if (screen === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Identification de la boutique…</p>
        </div>
      </div>
    );
  }

  if (screen === "erreur") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Card className="max-w-md py-6">
          <CardContent className="space-y-3 text-center">
            <ScanLine className="mx-auto size-10 text-stone-400" aria-hidden="true" />
            <h1 className="text-lg font-bold">QR de boutique</h1>
            <p className="text-sm text-muted-foreground">{erreur}</p>
            <div className="flex flex-col gap-2">
              <Button onClick={() => window.location.reload()} variant="outline" className="h-11">
                Réessayer
              </Button>
              <a href="/business/employe" className="text-xs font-semibold text-emerald-700 underline">
                Ouvrir mon espace pointage
              </a>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (screen === "resultat" && result) {
    return (
      <div className="min-h-screen bg-white pb-12">
        <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center gap-2 px-4 py-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Store className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-extrabold leading-tight">Pointage — {boutique?.uniteName}</h1>
              <p className="truncate text-xs text-muted-foreground">{formatDate(result.status === "ACCEPTED" ? result.heureIso : new Date().toISOString())}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleVoice}
              aria-pressed={voiceEnabled}
              aria-label={voiceEnabled ? "Désactiver l'annonce vocale" : "Activer l'annonce vocale"}
              className={cn(
                "h-10 w-10 border-stone-200 text-stone-400",
                voiceEnabled && "border-emerald-300 bg-emerald-50 text-emerald-700"
              )}
            >
              {voiceEnabled ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
            </Button>
            <LogoutIconButton
              label="Se déconnecter"
              className="text-stone-400 hover:bg-red-50 hover:text-red-600"
            />
          </div>
        </header>
        <main className="mx-auto max-w-md space-y-4 px-4 pt-6">
          {result.status === "ACCEPTED" ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-6 text-center">
              <ShieldCheck className="size-12 text-emerald-600" aria-hidden="true" />
              <p className="text-2xl font-extrabold uppercase tracking-widest text-emerald-800">
                {result.direction === "ENTRY" ? "Entrée" : "Sortie"} acceptée
              </p>
              <p className="text-4xl font-bold text-stone-900">{result.heure}</p>
              <p className="text-sm text-stone-700">{result.boutique.name} · selfie + GPS enregistrés</p>
              {result.horsHoraire ? (
                <Badge className="border-red-300 bg-red-600 text-white">Arrivée hors horaire</Badge>
              ) : result.retardMinutes != null && result.retardMinutes > 0 ? (
                <Badge className="border-amber-300 bg-amber-500 text-white">Retard de {formatDuree(result.retardMinutes)}</Badge>
              ) : result.direction === "ENTRY" ? (
                <Badge className="border-emerald-300 bg-emerald-100 text-emerald-800">À l&apos;heure</Badge>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-red-500 bg-red-50 p-6 text-center">
              <ShieldAlert className="size-12 text-red-600" aria-hidden="true" />
              <p className="text-2xl font-extrabold uppercase tracking-widest text-red-800">Pointage refusé</p>
              <p className="text-sm font-semibold text-red-700">{result.reason}</p>
              {result.reasonCode && REASON_LABELS[result.reasonCode] ? (
                <p className="text-xs text-red-600/80">Motif enregistré : {REASON_LABELS[result.reasonCode]}</p>
              ) : null}
            </div>
          )}
          {result.status === "ACCEPTED" && result.alerts.length > 0 ? (
            <ul className="space-y-1.5">
              {result.alerts.map((a) => (
                <li key={a} className="flex items-start gap-1.5 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                  {a}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2">
            <Button onClick={() => void resolveBoutique(boutique?.uniteId ?? null, boutique?.code ?? null)} variant="outline" className="h-12 font-bold">
              {result.status === "REFUSED" ? "Réessayer le pointage" : "Pointer à nouveau (sortie)"}
            </Button>
            <a href="/business/employe" className="text-center text-xs font-semibold text-emerald-700 underline">
              Voir mon historique de pointage
            </a>
          </div>
        </main>
      </div>
    );
  }

  // screen === "boutique"
  return (
    <div className="min-h-screen bg-white pb-12">
      <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-2 px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Store className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold leading-tight">Pointage Smart Business</h1>
            <p className="truncate text-xs text-muted-foreground">Boutique reconnue via le QR scanné</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={toggleVoice}
            aria-pressed={voiceEnabled}
            aria-label={voiceEnabled ? "Désactiver l'annonce vocale" : "Activer l'annonce vocale"}
            className={cn(
              "h-10 w-10 border-stone-200 text-stone-400",
              voiceEnabled && "border-emerald-300 bg-emerald-50 text-emerald-700"
            )}
          >
            {voiceEnabled ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
          </Button>
          <LogoutIconButton
            label="Se déconnecter"
            className="text-stone-400 hover:bg-red-50 hover:text-red-600"
          />
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-5">
        {boutique && !boutique.affected ? (
          <Card className="border-amber-300 bg-amber-50 py-4">
            <CardContent className="space-y-2 px-4 text-center">
              <UserRound className="mx-auto size-9 text-amber-600" aria-hidden="true" />
              <p className="text-sm font-bold text-amber-900">Boutique reconnue : {boutique.uniteName}</p>
              <p className="text-xs text-amber-800">
                Votre compte n&apos;est pas encore affecté à cette boutique. Demandez à votre patron de vous y affecter, puis réouvrez ce QR.
              </p>
            </CardContent>
          </Card>
        ) : boutique ? (
          <>
            <Card className="border-2 border-emerald-500 bg-emerald-50/60 py-5">
              <CardContent className="flex flex-col items-center gap-2 px-4 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                  <Store className="size-7" aria-hidden="true" />
                </span>
                <p className="text-lg font-extrabold text-stone-900">{boutique.uniteName}</p>
                <p className="font-mono text-xs text-muted-foreground">{boutique.code ?? ""}</p>
                <p className="flex items-center gap-1 text-xs text-emerald-800">
                  <MapPin className="size-3.5" aria-hidden="true" />
                  {boutique.hasGps ? `Contrôle GPS actif — rayon ${boutique.rayonM} m` : "Sans contrôle GPS"}
                </p>
              </CardContent>
            </Card>

            <Card className="py-4">
              <CardContent className="space-y-3 px-4">
                <p className="text-sm font-bold text-stone-900">Vous arrivez ou vous partez ?</p>
                <p className="text-xs text-muted-foreground">
                  Le système enregistre automatiquement votre <span className="font-semibold text-emerald-700">entrée</span> le matin ou votre{" "}
                  <span className="font-semibold text-stone-700">sortie</span> le soir — même procédure pour les deux.
                </p>
                <ol className="space-y-1 text-xs text-stone-600">
                  <li>1. La caméra s&apos;ouvre : prenez un selfie.</li>
                  <li>2. Votre position GPS est vérifiée dans le périmètre.</li>
                  <li>3. Date, heure, selfie et position sont enregistrés.</li>
                </ol>
                <Button
                  onClick={() => setCamOpen(true)}
                  className="h-14 w-full gap-2 text-base font-extrabold uppercase tracking-wide"
                >
                  <Camera className="size-5" aria-hidden="true" />
                  Je pointe maintenant
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  Selfie live + géolocalisation exigés (anti-triche). Horodatage par le serveur.
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </main>

      {/* Dialog caméra */}
      {camOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-xl">
            <div>
              <p className="text-base font-bold text-stone-900">Prise de selfie</p>
              <p className="text-xs text-muted-foreground">
                Regardez la caméra avant de valider — la photo est horodatée et jointe au journal.
              </p>
            </div>
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#052a1f]">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="h-full w-full scale-x-[-1] object-cover"
                aria-label="Aperçu caméra"
              />
              {!cameraReady && !cameraError ? (
                <div className="absolute inset-0 flex items-center justify-center bg-[#052a1f]">
                  <Loader2 className="size-8 animate-spin text-emerald-400" aria-hidden="true" />
                </div>
              ) : null}
              {cameraError ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#052a1f] p-4 text-center">
                  <CameraOff className="size-7 text-amber-400" aria-hidden="true" />
                  <p className="text-sm text-stone-200">{cameraError}</p>
                  <Button variant="outline" onClick={() => setCamOpen(false)} className="h-10">
                    Fermer
                  </Button>
                </div>
              ) : null}
            </div>
            {geoStatus !== "ok" ? (
              <p className={cn("flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs", geoStatus === "erreur" ? "bg-amber-50 text-amber-800" : "bg-stone-100 text-stone-600")}>
                {geoStatus === "erreur" ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />}
                {geoStatus === "erreur" ? (geoMessage ?? "Position indisponible") : "Recherche du signal GPS…"}
              </p>
            ) : (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">Position GPS capturée.</p>
            )}
            <Button onClick={() => void submitPointage()} disabled={!cameraReady || submitting} className="h-13 w-full gap-2 text-base font-bold">
              {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
              Prendre le selfie et pointer
            </Button>
            <Button onClick={() => setCamOpen(false)} variant="outline" className="h-10 w-full" disabled={submitting}>
              Annuler
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">
              {boutique ? `Pointage à ${boutique.uniteName}` : ""}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
