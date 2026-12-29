"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Html5Qrcode } from "html5-qrcode";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  ScanLine,
  ScanSearch,
  ShieldCheck,
  ShieldX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import {
  cameraErrorText,
  fetchSchoolOrgs,
  formatHeureDakar,
  loadStoredOrgId,
  playTone,
  storeOrgId,
  type SchoolOrg,
} from "../school-client";

type Direction = "ENTRY" | "EXIT";

type ScanApiResponse = {
  status?: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
  reason?: string;
  eleve?: { id: string; firstName: string; lastName: string; photoUrl: string | null; classeName: string; carteCode: string } | null;
  jour?: { entreeAt: string | null; sortieAt: string | null };
  tuteurs?: { id: string; name: string; phone: string; relation: string; photoUrl: string; peutRecuperer: boolean }[];
  alerts?: string[];
  error?: string;
};

type SessionLog = {
  key: number;
  time: string;
  label: string;
  detail: string;
  status: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
};

type PendingExit = { eleveId: string; eleveName: string; tuteurs: NonNullable<ScanApiResponse["tuteurs"]> };

const SCAN_THROTTLE_MS = 2500;

export default function VigileClient() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [orgName, setOrgName] = useState("");

  const [direction, setDirection] = useState<Direction>("ENTRY");
  const [pending, setPending] = useState<PendingExit | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ScanApiResponse | null>(null);
  const [resultDirection, setResultDirection] = useState<Direction>("ENTRY");
  const [logs, setLogs] = useState<SessionLog[]>([]);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanAtRef = useRef(0);
  const resultOpenRef = useRef(false);
  const submittingRef = useRef(false);
  const unmountedRef = useRef(false);
  const pendingRef = useRef<PendingExit | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const submitScanRef = useRef<(code: string, method: "QR_STATIQUE" | "MANUEL") => void>(() => undefined);
  const handleDecodeRef = useRef<(text: string) => void>(() => undefined);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  // Sécurité écran : GARDIEN ou DIRECTEUR d'une école.
  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchSchoolOrgs(["GARDIEN", "DIRECTEUR"]);
      if (!alive) return;
      if (list.length === 0) {
        toast.error("Accès réservé au gardien ou au directeur d'une école.");
        router.replace("/");
        return;
      }
      setOrgs(list);
      const stored = loadStoredOrgId();
      const initial = list.find((o) => o.organisation.id === stored) ?? list[0];
      if (initial) {
        setOrgId(initial.organisation.id);
        setOrgName(initial.organisation.name);
      }
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  const pushLog = useCallback((log: Omit<SessionLog, "key" | "time">) => {
    setLogs((prev) =>
      [{ ...log, key: Date.now() + Math.random(), time: formatHeureDakar(new Date().toISOString()) }, ...prev].slice(0, 12)
    );
  }, []);

  const submitScan = useCallback(
    async (rawCode: string, method: "QR_STATIQUE" | "MANUEL") => {
      const code = rawCode.trim();
      if (!code) {
        toast.error("Saisissez un code à vérifier.");
        return;
      }
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      const currentPending = pendingRef.current;
      try {
        const res = await fetch("/api/school/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orgId,
            code,
            direction: currentPending ? "EXIT" : direction,
            ...(currentPending ? { eleveId: currentPending.eleveId } : {}),
            method,
          }),
        });
        const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
        if (!res.ok || !data?.status) {
          toast.error(data?.error ?? "Erreur lors de la vérification du code.");
          return;
        }
        lastScanAtRef.current = Date.now();
        const effDir: Direction = currentPending ? "EXIT" : direction;
        setResult(data);
        setResultDirection(effDir);
        resultOpenRef.current = true;

        const label =
          data.eleve ? `${data.eleve.firstName} ${data.eleve.lastName}` : code.slice(0, 20);
        const detail =
          data.status === "ACCEPTED"
            ? `${effDir === "ENTRY" ? "Entrée" : "Sortie"} enregistrée`
            : data.status === "ATTENTE_TUTEUR"
              ? "Sortie en attente du tuteur"
              : (data.reason ?? "Refusé");
        pushLog({ label, detail, status: data.status });

        if (data.status === "ATTENTE_TUTEUR" && data.eleve) {
          setPending({ eleveId: data.eleve.id, eleveName: `${data.eleve.firstName} ${data.eleve.lastName}`, tuteurs: data.tuteurs ?? [] });
        }
        if (data.status === "ACCEPTED") setPending(null);
      } catch {
        toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
      } finally {
        submittingRef.current = false;
        if (!unmountedRef.current) setSubmitting(false);
      }
    },
    [direction, orgId, pushLog]
  );

  useEffect(() => {
    submitScanRef.current = (code, method) => {
      void submitScan(code, method);
    };
  }, [submitScan]);

  const handleDecode = useCallback((decodedText: string) => {
    const now = Date.now();
    if (now - lastScanAtRef.current < SCAN_THROTTLE_MS) return;
    if (resultOpenRef.current || submittingRef.current) return;
    lastScanAtRef.current = now;
    submitScanRef.current(decodedText, "QR_STATIQUE");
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
      const scanner = new Html5Qrcode("vigile-reader", { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText: string) => handleDecodeRef.current(decodedText),
        () => undefined
      );
      if (unmountedRef.current || scannerRef.current !== scanner) {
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
      // Caméra déjà arrêtée.
    }
  }, []);

  useEffect(() => {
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

  const closeResult = useCallback(() => {
    setResult(null);
    resultOpenRef.current = false;
    window.setTimeout(() => manualInputRef.current?.focus(), 60);
  }, []);

  function cancelPending() {
    setPending(null);
    toast.info("Sortie en attente annulée.");
  }

  if (!ready) {
    return <div className="mx-auto max-w-2xl p-6 text-sm text-muted-foreground">Chargement du poste de vigile…</div>;
  }

  const effectiveDirection: Direction = pending ? "EXIT" : direction;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* En-tête + école */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Poste de vigile</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {pending
              ? `Sortie en attente : ${pending.eleveName} — scannez le QR du tuteur`
              : `École : ${orgName || "—"}`}
          </p>
        </div>
        {orgs.length > 1 ? (
          <Select
            value={orgId}
            onValueChange={(v) => {
              if (pendingRef.current) {
                toast.error("Terminez d'abord la sortie en attente.");
                return;
              }
              setOrgId(v);
              storeOrgId(v);
              setOrgName(orgs.find((o) => o.organisation.id === v)?.organisation.name ?? "");
            }}
          >
            <SelectTrigger className="h-11 w-[200px]" aria-label="Choisir l'école">
              <SelectValue placeholder="École" />
            </SelectTrigger>
            <SelectContent>
              {orgs.map((o) => (
                <SelectItem key={o.organisation.id} value={o.organisation.id}>
                  {o.organisation.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      {/* Boutons ENTRÉE / SORTIE */}
      <div className="grid grid-cols-2 gap-3" role="group" aria-label="Sens du passage">
        <button
          type="button"
          onClick={() => setDirection("ENTRY")}
          disabled={Boolean(pending)}
          aria-pressed={!pending && direction === "ENTRY"}
          className={cn(
            "flex h-16 items-center justify-center gap-2 rounded-2xl border-2 text-lg font-bold transition-colors disabled:opacity-50",
            !pending && direction === "ENTRY"
              ? "border-emerald-600 bg-emerald-600 text-white shadow-md"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
          )}
        >
          <LogIn className="size-6" aria-hidden="true" />
          ENTRÉE
        </button>
        <button
          type="button"
          onClick={() => setDirection("EXIT")}
          disabled={Boolean(pending)}
          aria-pressed={Boolean(pending) || direction === "EXIT"}
          className={cn(
            "flex h-16 items-center justify-center gap-2 rounded-2xl border-2 text-lg font-bold transition-colors disabled:opacity-50",
            pending || (!pending && direction === "EXIT")
              ? "border-stone-700 bg-stone-700 text-white shadow-md"
              : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
          )}
        >
          <LogOut className="size-6" aria-hidden="true" />
          SORTIE
        </button>
      </div>

      {pending ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-amber-900">
                Sortie en attente — {pending.eleveName}
              </p>
              <p className="text-xs text-amber-800">
                Scannez le QR « TUT-… » du tuteur qui récupère l&apos;enfant, puis validez visuellement avec la grille de photos.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={cancelPending} className="shrink-0">
              <X className="size-4" aria-hidden="true" />
              Annuler
            </Button>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Tuteurs autorisés">
            {pending.tuteurs.map((t) => (
              <li key={t.id} className="flex flex-col items-center rounded-lg bg-white p-2 text-center ring-1 ring-amber-200">
                <img src={t.photoUrl} alt={`Photo de ${t.name}`} className="size-16 rounded-full object-cover ring-1 ring-stone-200" />
                <p className="mt-1 truncate text-xs font-bold">{t.name}</p>
                <p className="text-[10px] text-stone-500">{t.relation}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Caméra */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#052a1f]">
            <div id="vigile-reader" className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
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
                    <Button type="button" onClick={() => void startCamera()} className="h-11 px-5 font-semibold">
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
                      Présentez la carte QR de l&apos;élève (ELV-…) ou du tuteur (TUT-…) devant la caméra.
                    </p>
                    <Button type="button" onClick={() => void startCamera()} className="h-12 px-6 text-base font-semibold">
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
                ? `Caméra active — visez le QR (${effectiveDirection === "ENTRY" ? "entrée" : "sortie"})`
                : "Caméra désactivée"}
            </p>
            {cameraActive ? (
              <Button type="button" variant="outline" onClick={() => void stopCamera()} className="h-11 px-4 font-semibold">
                <CameraOff className="size-4" aria-hidden="true" />
                Arrêter
              </Button>
            ) : null}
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
              void submitScan(manualCode, "MANUEL");
              setManualCode("");
            }}
          >
            <Input
              ref={manualInputRef}
              value={manualCode}
              onChange={(event) => setManualCode(event.target.value)}
              placeholder="ELV-4X9K2Q ou TUT-… (saisie manuelle)"
              aria-label="Code carte élève ou QR tuteur"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              className="h-12 flex-1 text-base"
            />
            <Button type="submit" disabled={submitting || manualCode.trim().length === 0} className="h-12 px-6 text-base font-semibold">
              {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ScanSearch className="size-4" aria-hidden="true" />}
              Vérifier
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Journal de session */}
      <Card className="gap-3 py-4">
        <CardContent className="px-4">
          <h2 className="text-sm font-bold">Scans de cette session</h2>
          {logs.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">Aucun scan — le premier passage apparaîtra ici.</p>
          ) : (
            <ul className="mt-1 max-h-60 divide-y divide-stone-100 overflow-y-auto">
              {logs.map((l) => (
                <li key={l.key} className="flex items-center gap-3 py-2 text-sm">
                  <span
                    className={cn(
                      "flex size-8 shrink-0 items-center justify-center rounded-full",
                      l.status === "ACCEPTED"
                        ? "bg-emerald-100 text-emerald-700"
                        : l.status === "ATTENTE_TUTEUR"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-red-100 text-red-700"
                    )}
                    aria-hidden="true"
                  >
                    {l.status === "ACCEPTED" ? <ShieldCheck className="size-4" /> : <ShieldX className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{l.label}</p>
                    <p className="truncate text-xs text-muted-foreground">{l.detail}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{l.time}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Résultat plein écran */}
      {result ? <ResultScreen result={result} direction={resultDirection} onClose={closeResult} /> : null}
    </div>
  );
}

function ResultScreen({
  result,
  direction,
  onClose,
}: {
  result: ScanApiResponse;
  direction: Direction;
  onClose: () => void;
}) {
  useEffect(() => {
    if (result.status === "ACCEPTED") {
      navigator.vibrate?.([100, 50, 100]);
      playTone(880, 140);
      window.setTimeout(() => playTone(1175, 180), 160);
    } else if (result.status === "REFUSED") {
      navigator.vibrate?.(300);
      playTone(220, 320, "square");
    } else {
      navigator.vibrate?.(180);
      playTone(660, 200);
    }
  }, [result]);

  const theme =
    result.status === "ACCEPTED"
      ? { wrap: "border-emerald-500 bg-emerald-50", icon: "bg-emerald-600", title: "text-emerald-800", titleText: direction === "ENTRY" ? "Entrée enregistrée" : "Sortie confirmée", Icon: ShieldCheck }
      : result.status === "ATTENTE_TUTEUR"
        ? { wrap: "border-amber-500 bg-amber-50", icon: "bg-amber-500", title: "text-amber-800", titleText: "Attente du tuteur", Icon: AlertTriangle }
        : { wrap: "border-red-500 bg-red-50", icon: "bg-red-600", title: "text-red-800", titleText: "Accès refusé", Icon: ShieldX };

  const eleve = result.eleve;
  const name = eleve ? `${eleve.firstName} ${eleve.lastName}` : "Élève inconnu";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Résultat du scan">
      <style>{`@keyframes vigilePop { from { opacity: 0; transform: scale(0.92) translateY(14px); } to { opacity: 1; transform: scale(1) translateY(0); } }`}</style>
      <div
        className={cn("vigile-result-card w-full max-w-md rounded-2xl border-2 p-6 shadow-2xl", theme.wrap)}
        style={{ animation: "vigilePop 220ms ease-out" }}
      >
        <div className="flex flex-col items-center">
          <span className={cn("flex h-14 w-14 items-center justify-center rounded-full text-white shadow-md", theme.icon)}>
            <theme.Icon className="size-8" aria-hidden="true" />
          </span>
          <p className={cn("mt-2 text-center text-lg font-extrabold uppercase tracking-widest", theme.title)}>{theme.titleText}</p>

          {eleve?.photoUrl ? (
            <img
              src={eleve.photoUrl}
              alt={`Photo de ${name}`}
              className="mt-4 size-36 rounded-2xl object-cover ring-4 ring-white shadow-lg"
            />
          ) : (
            <span className="mt-4 flex size-36 items-center justify-center rounded-2xl bg-white text-3xl font-bold text-stone-500 shadow-lg">
              {initials(name)}
            </span>
          )}

          <p className="mt-3 text-center text-3xl font-bold leading-tight text-stone-900">{name}</p>
          {eleve ? <p className="text-sm font-medium text-stone-600">{eleve.classeName}</p> : null}

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-stone-700">
              {direction === "ENTRY" ? <LogIn className="size-3.5" aria-hidden="true" /> : <LogOut className="size-3.5" aria-hidden="true" />}
              {direction === "ENTRY" ? "Entrée" : "Sortie"} · {formatHeureDakar(new Date().toISOString())}
            </span>
            {eleve?.carteCode ? (
              <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 font-mono text-xs text-stone-600">
                {eleve.carteCode}
              </span>
            ) : null}
          </div>

          {result.jour?.entreeAt ? (
            <p className="mt-2 text-sm text-stone-700">
              Entrée du jour : <span className="font-bold">{formatHeureDakar(result.jour.entreeAt)}</span>
              {result.jour.sortieAt ? (
                <>
                  {" · "}Sortie : <span className="font-bold">{formatHeureDakar(result.jour.sortieAt)}</span>
                </>
              ) : null}
            </p>
          ) : null}

          {result.status === "REFUSED" && result.reason ? (
            <p className="mt-3 rounded-lg bg-white p-3 text-center text-base font-semibold text-red-700 ring-1 ring-red-200">
              {result.reason}
            </p>
          ) : null}

          {result.status === "ATTENTE_TUTEUR" && result.tuteurs ? (
            <div className="mt-3 w-full rounded-xl bg-white p-3 ring-1 ring-amber-200">
              <p className="mb-2 text-center text-sm font-bold text-amber-900">Tuteurs autorisés — vérifiez la personne</p>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {result.tuteurs.map((t) => (
                  <li key={t.id} className="flex flex-col items-center rounded-lg bg-amber-50 p-2 text-center">
                    <img src={t.photoUrl} alt={`Photo de ${t.name}`} className="size-16 rounded-full object-cover ring-1 ring-amber-200" />
                    <p className="mt-1 truncate text-xs font-bold">{t.name}</p>
                    <p className="text-[10px] text-stone-500">{t.relation}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-center text-xs font-medium text-amber-800">
                Scannez ensuite le QR du tuteur (TUT-…) pour finaliser la sortie.
              </p>
            </div>
          ) : null}

          {result.alerts && result.alerts.length > 0 ? (
            <ul className="mt-3 w-full space-y-2">
              {result.alerts.map((a) => (
                <li key={a} className="flex items-start gap-2 rounded-lg bg-amber-100 p-3 text-left text-sm font-medium text-amber-900">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span>{a}</span>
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
