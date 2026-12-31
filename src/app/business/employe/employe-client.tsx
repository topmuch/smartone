"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Store,
  Timer,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QrImage } from "@/components/smartone/QrImage";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
import { cn, formatDate, formatDuree, formatTime } from "@/lib/utils";
import { useBusinessOrg } from "../use-orgs";

type Affectation = { uniteId: string; uniteName: string; days: string; startHour: number; endHour: number };

type QrData = {
  qr: string;
  secondsRemaining: number;
  selfieRefUrl: string | null;
  profil: { nom: string; poste: string | null; active: boolean };
  affectations: Affectation[];
  attenduAujourdhui: boolean;
  historique: {
    id: string;
    direction: string;
    uniteName: string | null;
    serverTime: string;
    retardMinutes: number | null;
  }[];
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
    }
  | { status: "REFUSED"; reasonCode: string; reason: string };

type DialogMode = "pointage" | "enrolement";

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
      return "Géolocalisation refusée. Autorisez la position dans les réglages du navigateur — elle est obligatoire dans les boutiques contrôlées par GPS.";
    case 2:
      return "Position indisponible. Vérifiez que le GPS de votre téléphone est actif puis réessayez.";
    case 3:
      return "Le GPS met trop de temps à répondre. Sortez en plein air ou réessayez.";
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

export default function EmployeClient() {
  const { orgs, orgId, setOrgId, loading: orgsLoading, denied } = useBusinessOrg(["EMPLOYE"]);
  const [data, setData] = useState<QrData | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [uniteId, setUniteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Dialog caméra / pointage
  const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [geoStatus, setGeoStatus] = useState<"attente" | "ok" | "erreur">("attente");
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PointageReponse | null>(null);

  // Scanner du QR mural de la boutique (l'employé arrive et scanne le QR près du comptoir)
  const [scanOpen, setScanOpen] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const geoRef = useRef<{ lat: number; lng: number } | null>(null);
  const refetchRef = useRef<() => void>(() => undefined);

  const fetchQr = useCallback(async () => {
    if (!orgId) return;
    try {
      const res = await fetch(`/api/business/employe/qr?orgId=${orgId}`);
      const json = (await res.json().catch(() => null)) as QrData | { error: string } | null;
      if (!res.ok || !json || "error" in json) return;
      setData(json);
      setCountdown(json.secondsRemaining);
      // Boutique présélectionnée : unique affectation, ou celle mémorisée.
      setUniteId((current) => {
        if (json.affectations.length === 1) return json.affectations[0]?.uniteId ?? null;
        if (current && json.affectations.some((a) => a.uniteId === current)) return current;
        return json.affectations[0]?.uniteId ?? null;
      });
    } catch {
      // Nouvel essai au tick suivant.
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    refetchRef.current = () => void fetchQr();
    void fetchQr();
    // Rafraîchissement 10 s : garde le QR du moment sans dérive d'horloge.
    const poll = window.setInterval(() => void fetchQr(), 10_000);
    return () => window.clearInterval(poll);
  }, [fetchQr]);

  // Compte à rebours local 1 s ; à 0, re-demande immédiatement le QR suivant.
  useEffect(() => {
    const tick = window.setInterval(() => {
      setCountdown((s) => (s === null || s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (countdown === 0 && dialogMode === null) {
      const t = window.setTimeout(() => refetchRef.current(), 400);
      return () => window.clearTimeout(t);
    }
  }, [countdown, dialogMode]);

  // ─── Caméra du dialog ────────────────────────────────────────

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraReady(false);
  }, []);

  useEffect(() => {
    if (dialogMode === null) {
      stopCamera();
      setResult(null);
      setCameraError(null);
      setGeoStatus("attente");
      setGeoMessage(null);
      geoRef.current = null;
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
  }, [dialogMode, stopCamera]);

  async function submitPointage() {
    if (!orgId || !uniteId || !videoRef.current) return;
    const selfie = captureSelfie(videoRef.current);
    if (!selfie) {
      toast.error("Capture impossible — réouvrez la caméra puis réessayez.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/business/pointage?orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uniteId,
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
      refetchRef.current();
    } catch {
      toast.error("Erreur réseau — vérifiez votre connexion puis réessayez");
    } finally {
      setSubmitting(false);
    }
  }

  // ─── Scanner du QR mural de la boutique ──────────────────────

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner) {
      try {
        await scanner.stop();
        scanner.clear();
      } catch {
        // déjà arrêté
      }
    }
  }, []);

  useEffect(() => {
    if (!scanOpen) {
      void stopScanner();
      setScanError(null);
      return;
    }
    let alive = true;
    async function start() {
      setScanError(null);
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        await new Promise((r) => window.setTimeout(r, 60)); // laisse monter le div du reader
        if (!alive) return;
        const scanner = new Html5Qrcode("employe-qr-reader", { verbose: false });
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            if (!alive) return;
            void handleDecode(decoded);
          },
          () => undefined
        );
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        setScanError(
          name === "NotAllowedError"
            ? "Accès caméra refusé — autorisez la caméra pour scanner le QR de la boutique."
            : "Impossible d'activer le scanner. Fermez les autres applications qui utilisent la caméra puis réessayez."
        );
      }
    }
    void start();
    return () => {
      alive = false;
    };
  }, [scanOpen, stopScanner]);

  /** Décode le QR mural : lien /business/pointer?u=… ou code BQE-XXXX brut. */
  async function handleDecode(raw: string) {
    await stopScanner();
    setScanOpen(false);
    const uMatch = raw.match(/[?&]u=([A-Za-z0-9_-]+)/);
    const codeMatch = raw.match(/BQE-[A-Z0-9]{4,8}/);
    try {
      const params = uMatch ? `u=${uMatch[1]}` : codeMatch ? `code=${encodeURIComponent(codeMatch[0])}` : `code=${encodeURIComponent(raw.trim())}`;
      const res = await fetch(`/api/business/boutique-resolve?${params}`);
      const json = (await res.json().catch(() => null)) as { orgId: string; uniteId: string; uniteName: string; affected: boolean } | { error: string } | null;
      if (!res.ok || !json || "error" in json) {
        toast.error(json && "error" in json ? json.error : "QR de boutique invalide");
        return;
      }
      setOrgId(json.orgId);
      setUniteId(json.uniteId);
      if (!json.affected) {
        toast.error(`Boutique ${json.uniteName} reconnue, mais votre compte n'y est pas affecté — demandez à votre patron.`);
        return;
      }
      toast.success(`Boutique ${json.uniteName} reconnue — procédez au selfie`);
      setDialogMode("pointage");
    } catch {
      toast.error("Erreur réseau — réessayez");
    }
  }

  async function submitEnrolement() {
    if (!orgId || !videoRef.current) return;
    const selfie = captureSelfie(videoRef.current);
    if (!selfie) {
      toast.error("Capture impossible — réessayez");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/business/employe/selfie?orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selfie }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success("Photo de référence enregistrée");
      setDialogMode(null);
      refetchRef.current();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSubmitting(false);
    }
  }

  if (orgsLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Loader2 className="size-8 animate-spin text-emerald-700" aria-hidden="true" />
      </div>
    );
  }

  if (denied || !orgId) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white p-6">
        <Card className="max-w-md py-6">
          <CardContent className="space-y-2 text-center">
            <UserRound className="mx-auto size-10 text-stone-400" aria-hidden="true" />
            <h1 className="text-lg font-bold">Espace employé</h1>
            <p className="text-sm text-muted-foreground">
              Aucune organisation Smart Business ne vous a enregistré comme employé. Demandez à votre patron.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const uniteChoisie = data?.affectations.find((a) => a.uniteId === uniteId) ?? null;

  return (
    <div className="min-h-screen bg-white pb-12">
      <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center gap-2 px-4 py-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Store className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold leading-tight">Mon pointage</h1>
            <p className="truncate text-xs text-muted-foreground">
              {data?.profil.nom ?? ""}
              {data?.profil.poste ? ` · ${data.profil.poste}` : ""}
            </p>
          </div>
          {orgs.length > 1 ? (
            <Select value={orgId} onValueChange={setOrgId}>
              <SelectTrigger aria-label="Changer d'organisation" className="h-9 w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {orgs.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <LogoutIconButton
            label="Se déconnecter de l'espace pointage"
            className="border border-stone-200 text-stone-500 hover:bg-red-50 hover:text-red-600"
          />
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 px-4 pt-4">
        {/* Enrôlement du selfie de référence */}
        {data && !data.selfieRefUrl ? (
          <Card className="border-amber-300 bg-amber-50 py-3">
            <CardContent className="space-y-2 px-4">
              <p className="flex items-start gap-2 text-sm font-semibold text-amber-900">
                <Camera className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                Photo de référence manquante
              </p>
              <p className="text-xs text-amber-800">
                Prenez une photo de votre visage une première fois : elle servira de référence pour vos pointages.
              </p>
              <Button onClick={() => setDialogMode("enrolement")} variant="outline" className="h-11 w-full gap-2 border-amber-400 font-semibold">
                <Camera className="size-4" aria-hidden="true" />
                Prendre ma photo de référence
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {/* QR rotatif */}
        <Card className="py-5">
          <CardContent className="flex flex-col items-center gap-3 px-4">
            <div className="flex w-full items-center justify-between">
              <h2 className="text-sm font-bold text-stone-900">Mon QR de pointage</h2>
              <Button variant="ghost" size="icon" className="size-8" aria-label="Rafraîchir le QR" onClick={() => refetchRef.current()}>
                <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              </Button>
            </div>
            {data ? (
              <>
                <div className="rounded-2xl border-2 border-emerald-600 bg-white p-3 shadow-sm">
                  <QrImage value={data.qr} size={230} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Code : <span className="font-mono font-bold text-stone-800">{data.qr}</span>
                </p>
                <div className="w-full space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                    <span className="inline-flex items-center gap-1">
                      <Timer className="size-3.5" aria-hidden="true" />
                      Régénéré dans {countdown ?? 0} s
                    </span>
                    <span className="text-muted-foreground">anti-triche : change toutes les 30 s</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className={cn("h-full rounded-full transition-all duration-1000 ease-linear", (countdown ?? 0) <= 5 ? "bg-amber-500" : "bg-emerald-600")}
                      style={{ width: `${((countdown ?? 0) / 30) * 100}%` }}
                    />
                  </div>
                </div>
                <p className="text-center text-xs text-stone-500">
                  Présentez ce QR à la pointeuse du patron, ou pointez vous-même ci-dessous depuis la boutique.
                </p>
              </>
            ) : (
              <div className="flex h-[270px] w-[270px] items-center justify-center rounded-2xl bg-stone-100">
                <Loader2 className="size-7 animate-spin text-stone-400" aria-hidden="true" />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Pointage BYOD */}
        <Card className="py-4">
          <CardContent className="space-y-3 px-4">
            <h2 className="text-sm font-bold text-stone-900">Je pointe moi-même (BYOD)</h2>
            {data && data.affectations.length === 0 ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Vous n&apos;êtes affecté à aucune boutique — demandez à votre patron.
              </p>
            ) : (
              <>
                {data && data.affectations.length > 1 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-stone-700">Boutique où vous pointer</p>
                    <Select value={uniteId ?? undefined} onValueChange={setUniteId}>
                      <SelectTrigger aria-label="Boutique de pointage" className="h-11">
                        <SelectValue placeholder="Choisir la boutique" />
                      </SelectTrigger>
                      <SelectContent>
                        {data.affectations.map((a) => (
                          <SelectItem key={a.uniteId} value={a.uniteId}>
                            {a.uniteName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : uniteChoisie ? (
                  <p className="text-sm text-stone-700">
                    Boutique : <span className="font-bold">{uniteChoisie.uniteName}</span> ({uniteChoisie.startHour}h – {uniteChoisie.endHour}h)
                  </p>
                ) : null}
                <Button
                  onClick={() => setDialogMode("pointage")}
                  disabled={!uniteId || submitting}
                  className="h-14 w-full gap-2 text-base font-extrabold uppercase tracking-wide"
                >
                  <LogIn className="size-5" aria-hidden="true" />
                  Je pointe
                </Button>
                <Button
                  onClick={() => setScanOpen(true)}
                  variant="outline"
                  disabled={submitting}
                  className="h-12 w-full gap-2 font-bold"
                >
                  <ScanLine className="size-5" aria-hidden="true" />
                  Scanner le QR de la boutique
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  Arrivé à la boutique ? Scannez le QR placé près du comptoir : selfie + GPS vérifiés, entrée / sortie détectées automatiquement.
                </p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Historique 7 jours */}
        <section aria-label="Historique de pointage" className="space-y-2">
          <h2 className="text-sm font-bold text-stone-900">Mes 7 derniers jours</h2>
          {!data || data.historique.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 p-5 text-center text-sm text-muted-foreground">
              Aucun pointage enregistré sur les 7 derniers jours.
            </p>
          ) : (
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200">
              {data.historique.map((h) => (
                <li key={h.id} className="flex items-center gap-3 p-3">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-full",
                      h.direction === "ENTRY" ? "bg-emerald-100 text-emerald-700" : "bg-stone-200 text-stone-600"
                    )}
                  >
                    {h.direction === "ENTRY" ? <LogIn className="size-4" aria-hidden="true" /> : <LogOut className="size-4" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-stone-900">
                      {h.direction === "ENTRY" ? "Entrée" : "Sortie"} · {h.uniteName ?? "Boutique"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(h.serverTime)} à {formatTime(h.serverTime)}
                    </p>
                  </div>
                  {h.retardMinutes && h.retardMinutes > 0 ? (
                    <Badge variant="outline" className="shrink-0 bg-amber-100 text-amber-800">
                      Retard de {formatDuree(h.retardMinutes)}
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {/* Dialog scanner du QR mural */}
      <Dialog open={scanOpen} onOpenChange={(open) => !open && setScanOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Scanner le QR de la boutique</DialogTitle>
            <DialogDescription>
              Cadrez le QR imprimé près du comptoir : la boutique est reconnue automatiquement, puis la caméra selfie s&apos;ouvre.
            </DialogDescription>
          </DialogHeader>
          <div id="employe-qr-reader" className="min-h-[240px] overflow-hidden rounded-xl bg-[#052a1f]" aria-label="Zone de scan du QR boutique" />
          {scanError ? (
            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              {scanError}
            </p>
          ) : null}
          <Button variant="outline" onClick={() => setScanOpen(false)} className="h-11 w-full">
            Annuler
          </Button>
        </DialogContent>
      </Dialog>

      {/* Dialog caméra : pointage ou enrôlement */}
      <Dialog open={dialogMode !== null} onOpenChange={(open) => !open && setDialogMode(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialogMode === "enrolement" ? "Photo de référence" : result ? "Pointage enregistré" : "Prise de selfie"}</DialogTitle>
            <DialogDescription>
              {dialogMode === "enrolement"
                ? "Votre visage, bien éclairé, seul sur la photo."
                : result
                  ? "Résultat horodaté par le serveur."
                  : "Regardez la caméra avant de valider — la photo est horodatée et jointe au journal."}
            </DialogDescription>
          </DialogHeader>

          {result ? (
            result.status === "ACCEPTED" ? (
              <div className="space-y-3">
                <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-5 text-center">
                  <ShieldCheck className="size-10 text-emerald-600" aria-hidden="true" />
                  <p className="text-xl font-extrabold uppercase tracking-widest text-emerald-800">
                    {result.direction === "ENTRY" ? "Entrée" : "Sortie"} acceptée
                  </p>
                  <p className="text-3xl font-bold text-stone-900">{result.heure}</p>
                  <p className="text-sm text-stone-700">{result.boutique.name}</p>
                  {result.horsHoraire ? (
                    <Badge className="border-red-300 bg-red-600 text-white">Arrivée hors horaire</Badge>
                  ) : result.retardMinutes != null && result.retardMinutes > 0 ? (
                    <Badge className="border-amber-300 bg-amber-500 text-white">Retard de {formatDuree(result.retardMinutes)}</Badge>
                  ) : result.direction === "ENTRY" ? (
                    <Badge className="border-emerald-300 bg-emerald-100 text-emerald-800">À l&apos;heure</Badge>
                  ) : null}
                </div>
                {result.alerts.length > 0 ? (
                  <ul className="space-y-1.5">
                    {result.alerts.map((a) => (
                      <li key={a} className="flex items-start gap-1.5 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-700">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        {a}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <Button onClick={() => setDialogMode(null)} className="h-12 w-full font-bold">
                  Terminer
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-red-500 bg-red-50 p-5 text-center">
                  <ShieldAlert className="size-10 text-red-600" aria-hidden="true" />
                  <p className="text-xl font-extrabold uppercase tracking-widest text-red-800">Pointage refusé</p>
                  <p className="text-sm font-semibold text-red-700">{result.reason}</p>
                  {result.reasonCode && REASON_LABELS[result.reasonCode] ? (
                    <p className="text-xs text-red-600/80">Motif enregistré : {REASON_LABELS[result.reasonCode]}</p>
                  ) : null}
                </div>
                <Button onClick={() => setDialogMode(null)} variant="outline" className="h-12 w-full font-bold">
                  Fermer et réessayer plus tard
                </Button>
              </div>
            )
          ) : (
            <div className="space-y-3">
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
                    <Button variant="outline" onClick={() => setDialogMode(null)} className="h-10">
                      Fermer
                    </Button>
                  </div>
                ) : null}
              </div>

              {geoStatus !== "ok" ? (
                <p className={cn("flex items-start gap-1.5 rounded-lg px-3 py-2 text-xs", geoStatus === "erreur" ? "bg-amber-50 text-amber-800" : "bg-stone-100 text-stone-600")}>
                  {geoStatus === "erreur" ? <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden="true" />}
                  {geoStatus === "erreur"
                    ? (geoMessage ?? "Position indisponible")
                    : "Recherche du signal GPS…"}
                </p>
              ) : (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">Position GPS capturée.</p>
              )}

              {dialogMode === "pointage" ? (
                <>
                  <Button onClick={() => void submitPointage()} disabled={!cameraReady || submitting} className="h-13 w-full gap-2 text-base font-bold">
                    {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
                    Prendre le selfie et pointer
                  </Button>
                  <p className="text-center text-[11px] text-muted-foreground">
                    {uniteChoisie ? `Pointage à ${uniteChoisie.uniteName}` : "Choisissez d'abord une boutique"}
                  </p>
                </>
              ) : (
                <Button onClick={() => void submitEnrolement()} disabled={!cameraReady || submitting} className="h-13 w-full gap-2 text-base font-bold">
                  {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
                  Enregistrer ma photo de référence
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
