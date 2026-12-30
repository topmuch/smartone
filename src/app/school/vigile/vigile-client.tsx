"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Html5Qrcode } from "html5-qrcode";
import {
  AlertTriangle,
  BusFront,
  Camera,
  CameraOff,
  Car,
  CheckCircle2,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  ScanLine,
  ScanSearch,
  ShieldCheck,
  ShieldX,
  Utensils,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, initials } from "@/lib/utils";
import { LogoutIconButton } from "@/components/smartone/LogoutButton";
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
type Mode = "standard" | "cantine" | "bus";

type ScanApiResponse = {
  status?: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
  reason?: string;
  eleve?: { id: string; firstName: string; lastName: string; photoUrl: string | null; classeName: string; carteCode: string; sortieAutonome?: boolean } | null;
  jour?: { entreeAt: string | null; sortieAt: string | null };
  tuteurs?: { id: string; name: string; phone: string; relation: string; photoUrl: string; peutRecuperer: boolean }[];
  /** Règle 18 — liste fusionnée : tuteurs + personnes autorisées à récupérer. */
  personnes?: PersonneRecup[];
  abonnement?: { type: string; mois: string | null } | null;
  repasAt?: string;
  bus?: { id: string; name: string } | null;
  arret?: string | null;
  sens?: "MONTÉE" | "DESCENTE";
  alerts?: string[];
  error?: string;
};

type PersonneRecup = { type: "TUTEUR" | "AUTORISE"; id: string; name: string; relation: string; photoUrl: string };

type SessionLog = {
  key: number;
  time: string;
  label: string;
  detail: string;
  status: "ACCEPTED" | "REFUSED" | "ATTENTE_TUTEUR";
};

type PendingExit = { eleveId: string; eleveName: string; personnes: PersonneRecup[] };

const SCAN_THROTTLE_MS = 2500;

export default function VigileClient() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [orgs, setOrgs] = useState<SchoolOrg[]>([]);
  const [orgId, setOrgId] = useState("");
  const [orgName, setOrgName] = useState("");

  const [direction, setDirection] = useState<Direction>("ENTRY");
  const [mode, setMode] = useState<Mode>("standard");
  const [buses, setBuses] = useState<{ id: string; name: string }[]>([]);
  const [busId, setBusId] = useState("");
  const [pending, setPending] = useState<PendingExit | null>(null);
  // Validation de remise (règle 18) : le gardien sélectionne la PHOTO de la
  // personne (tuteur ou personne autorisée) présente devant lui, puis confirme.
  const [remiseTuteur, setRemiseTuteur] = useState<PersonneRecup | null>(null);
  const [remiseBusy, setRemiseBusy] = useState(false);
  // Alerte rouge (règle 18) : personne NON autorisée à récupérer l'élève.
  const [alerteRouge, setAlerteRouge] = useState(false);
  const [alerteNom, setAlerteNom] = useState("");
  const [alerteBusy, setAlerteBusy] = useState(false);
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

  // Liste des buses (mode Bus) — le gardien lit la flotte, le directeur la gère.
  useEffect(() => {
    if (mode !== "bus" || !orgId) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/school/bus?orgId=${orgId}`);
        if (!res.ok || !alive) return;
        const data = (await res.json()) as { buses: { id: string; name: string }[] };
        setBuses(data.buses ?? []);
        setBusId((current) => (data.buses.some((b) => b.id === current) ? current : (data.buses[0]?.id ?? "")));
      } catch {
        // Silencieux : réessai au prochain changement de mode.
      }
    })();
    return () => {
      alive = false;
    };
  }, [mode, orgId]);

  const endpointOf = useCallback((m: Mode): string => {
    if (m === "cantine") return "/api/school/scan-cantine";
    if (m === "bus") return "/api/school/scan-bus";
    return "/api/school/scan";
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
      const activeMode: Mode = currentPending ? "standard" : mode;
      const payload =
        activeMode === "cantine"
          ? { orgId, code, method }
          : activeMode === "bus"
            ? { orgId, code, method, busId }
            : {
                orgId,
                code,
                direction: currentPending ? "EXIT" : direction,
                ...(currentPending ? { eleveId: currentPending.eleveId } : {}),
                method,
              };
      try {
        const res = await fetch(endpointOf(activeMode), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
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
            ? activeMode === "cantine"
              ? "Repas accepté"
              : activeMode === "bus"
                ? `Bus ${data.bus?.name ?? ""} · ${data.sens ?? ""}`.trim()
                : `${effDir === "ENTRY" ? "Entrée" : "Sortie"} enregistrée`
            : data.status === "ATTENTE_TUTEUR"
              ? "Sortie en attente du tuteur"
              : (data.reason ?? "Refusé");
        pushLog({ label, detail, status: data.status });

        if (data.status === "ATTENTE_TUTEUR" && data.eleve) {
          const personnes: PersonneRecup[] =
            data.personnes ??
            (data.tuteurs ?? []).map((t) => ({
              type: "TUTEUR" as const,
              id: t.id,
              name: t.name,
              relation: t.relation,
              photoUrl: t.photoUrl,
            }));
          setPending({ eleveId: data.eleve.id, eleveName: `${data.eleve.firstName} ${data.eleve.lastName}`, personnes });
        }
        if (data.status === "ACCEPTED") setPending(null);
      } catch {
        toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
      } finally {
        submittingRef.current = false;
        if (!unmountedRef.current) setSubmitting(false);
      }
    },
    [busId, direction, endpointOf, mode, orgId, pushLog]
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
    setRemiseTuteur(null);
    toast.info("Sortie en attente annulée.");
  }

  /** Validation de remise : sortie finalisée pour la personne (tuteur ou
   *  personne autorisée — règle 18) choisie par le gardien. */
  async function validateRemise() {
    if (!pending || !remiseTuteur || remiseBusy) return;
    setRemiseBusy(true);
    try {
      const prefix = remiseTuteur.type === "TUTEUR" ? "TUT" : "AUT";
      const res = await fetch("/api/school/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          direction: "EXIT",
          code: `${prefix}-${remiseTuteur.id}`,
          eleveId: pending.eleveId,
          method: "MANUEL",
        }),
      });
      const data = (await res.json().catch(() => null)) as ScanApiResponse | null;
      if (!res.ok || !data?.status) {
        toast.error(data?.error ?? "Validation de la remise impossible");
        return;
      }
      lastScanAtRef.current = Date.now();
      setResult(data);
      setResultDirection("EXIT");
      resultOpenRef.current = true;
      pushLog({
        label: pending.eleveName,
        detail:
          data.status === "ACCEPTED"
            ? `Sortie confirmée — remise à ${remiseTuteur.name} (${remiseTuteur.type === "TUTEUR" ? "tuteur" : "personne autorisée"})`
            : (data.reason ?? "Refusé"),
        status: data.status,
      });
      if (data.status === "ACCEPTED") setPending(null);
      setRemiseTuteur(null);
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
    } finally {
      setRemiseBusy(false);
    }
  }

  /** Règle 18 — alerte rouge : la personne présente n'est PAS dans la liste.
   *  Sortie NON validée, directeur + parents alertés, journal REFUSED. */
  async function declencherAlerteRouge() {
    if (!pending || alerteBusy) return;
    setAlerteBusy(true);
    try {
      const res = await fetch("/api/school/alerte-recuperateur", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, eleveId: pending.eleveId, nomDeclare: alerteNom.trim() || undefined }),
      });
      const data = (await res.json().catch(() => null)) as { status?: string; reason?: string; error?: string } | null;
      if (!res.ok || !data?.status) {
        toast.error(data?.error ?? "Envoi de l'alerte impossible");
        return;
      }
      setResult({
        status: "REFUSED",
        reason: data.reason ?? "Récupérateur non autorisé — sortie bloquée, directeur et parents alertés",
        eleve: { id: pending.eleveId, firstName: pending.eleveName, lastName: "", photoUrl: null, classeName: "", carteCode: "" },
        alerts: ["Directeur et parents alertés — la sortie n'est pas validée"],
      });
      setResultDirection("EXIT");
      resultOpenRef.current = true;
      pushLog({
        label: pending.eleveName,
        detail: `ALERTE — récupérateur non autorisé${alerteNom.trim() ? ` : ${alerteNom.trim()}` : ""}`,
        status: "REFUSED",
      });
      setPending(null);
      setAlerteRouge(false);
      setAlerteNom("");
    } catch {
      toast.error("Erreur réseau — vérifiez la connexion du téléphone.");
    } finally {
      setAlerteBusy(false);
    }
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
        <div className="flex items-center gap-2">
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
          <LogoutIconButton
            label="Se déconnecter du poste de vigile"
            className="border border-stone-200 text-stone-500 hover:bg-red-50 hover:text-red-600"
          />
        </div>
      </div>

      {/* Mode de scan : standard (entrée/sortie), cantine, bus */}
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Mode du scan">
        {(
          [
            { key: "standard", label: "Entrée / Sortie", Icon: ScanLine },
            { key: "cantine", label: "Cantine", Icon: Utensils },
            { key: "bus", label: "Bus", Icon: BusFront },
          ] as const
        ).map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              if (pendingRef.current) {
                toast.error("Terminez d'abord la sortie en attente.");
                return;
              }
              setMode(key);
            }}
            disabled={Boolean(pending)}
            aria-pressed={!pending && mode === key}
            className={cn(
              "flex h-12 flex-col items-center justify-center gap-0.5 rounded-xl border-2 text-xs font-bold transition-colors disabled:opacity-50",
              !pending && mode === key
                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                : "border-stone-200 bg-white text-stone-500 hover:bg-stone-50"
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {mode === "bus" && !pending ? (
        <Card className="gap-3 py-4">
          <CardContent className="px-4">
            <div className="flex items-center gap-3">
              <BusFront className="size-5 shrink-0 text-emerald-700" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">Bus scanné</p>
                <p className="text-xs text-muted-foreground">Le scan alterne montée / descente pour chaque bus.</p>
              </div>
            </div>
            {buses.length === 0 ? (
              <p className="mt-2 text-sm text-amber-800">
                Aucun bus créé — le directeur doit ajouter la flotte dans « Cantine &amp; Bus ».
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {buses.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBusId(b.id)}
                    aria-pressed={busId === b.id}
                    className={cn(
                      "rounded-full border-2 px-3 py-1.5 text-sm font-bold transition-colors",
                      busId === b.id
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-stone-200 bg-white text-stone-600"
                    )}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {mode === "cantine" && !pending ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-bold">Mode cantine</p>
          <p className="text-xs">
            Le repas est accepté si l&apos;élève a un abonnement actif (mensuel ou pass du jour) et n&apos;a pas déjà été servi aujourd&apos;hui.
          </p>
        </div>
      ) : null}

      {/* Boutons ENTRÉE / SORTIE — uniquement en mode standard */}
      {mode === "standard" ? (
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
      ) : null}

      {pending ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-amber-900">
                Sortie en attente — {pending.eleveName}
              </p>
              <p className="text-xs text-amber-800">
                Touchez la photo de la personne présente devant vous pour valider la remise, ou scannez son QR « TUT-… ».
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={cancelPending} className="shrink-0">
              <X className="size-4" aria-hidden="true" />
              Annuler
            </Button>
          </div>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Personnes autorisées">
            {pending.personnes.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => setRemiseTuteur(t)}
                  className="flex w-full flex-col items-center rounded-lg bg-white p-2 text-center ring-1 ring-amber-200 transition hover:ring-2 hover:ring-emerald-400 active:scale-[0.98]"
                  aria-label={`Valider la remise à ${t.name}`}
                >
                  <img src={t.photoUrl} alt={`Photo de ${t.name}`} className="size-16 rounded-full object-cover ring-1 ring-stone-200" />
                  <p className="mt-1 truncate text-xs font-bold">{t.name}</p>
                  <p className="text-[10px] text-stone-500">{t.relation}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Validation de remise : confirmation visuelle par le gardien */}
      <Dialog open={remiseTuteur !== null} onOpenChange={(v) => !v && setRemiseTuteur(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Valider la remise de {pending?.eleveName}</DialogTitle>
            <DialogDescription>
              Confirmez que la personne ci-dessous est bien présente devant vous et récupère l&apos;enfant.
            </DialogDescription>
          </DialogHeader>
          {remiseTuteur ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <img
                src={remiseTuteur.photoUrl}
                alt={`Photo de ${remiseTuteur.name}`}
                className="size-28 rounded-2xl object-cover ring-2 ring-emerald-300"
              />
              <p className="text-base font-bold">{remiseTuteur.name}</p>
              <p className="text-xs text-muted-foreground">
                {remiseTuteur.relation} · {remiseTuteur.type === "TUTEUR" ? "tuteur légal" : "personne autorisée"}
              </p>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemiseTuteur(null)} disabled={remiseBusy}>
              Annuler
            </Button>
            <Button
              onClick={() => void validateRemise()}
              disabled={remiseBusy}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {remiseBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
              Valider la remise
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Alerte rouge (règle 18) : récupérateur hors liste */}
      <Dialog open={alerteRouge} onOpenChange={(v) => !alerteBusy && setAlerteRouge(v)}>
        <DialogContent className="max-w-sm border-red-300">
          <DialogHeader>
            <DialogTitle className="text-red-800">Personne non autorisée ?</DialogTitle>
            <DialogDescription>
              L&apos;alerte part immédiatement au directeur et aux parents, et la sortie reste bloquée. Inscrivez le nom de
              la personne si vous le connaissez (facultatif).
            </DialogDescription>
          </DialogHeader>
          <Input
            value={alerteNom}
            onChange={(e) => setAlerteNom(e.target.value)}
            placeholder="Nom de la personne (facultatif)"
            aria-label="Nom de la personne non autorisée"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAlerteRouge(false)} disabled={alerteBusy}>
              Retour
            </Button>
            <Button
              onClick={() => void declencherAlerteRouge()}
              disabled={alerteBusy}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {alerteBusy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ShieldX className="size-4" aria-hidden="true" />}
              Déclencher l&apos;alerte
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
                      {mode === "cantine"
                        ? "Présentez la carte QR de l'élève (ELV-…) pour le repas cantine."
                        : mode === "bus"
                          ? "Présentez la carte QR de l'élève (ELV-…) pour la montée ou la descente du bus."
                          : "Présentez la carte QR de l'élève (ELV-…) ou du tuteur (TUT-…) devant la caméra."}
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
                ? `Caméra active — visez le QR (${mode === "cantine" ? "cantine" : mode === "bus" ? `bus ${buses.find((b) => b.id === busId)?.name ?? ""}`.trim() : effectiveDirection === "ENTRY" ? "entrée" : "sortie"})`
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
              aria-label={mode === "cantine" ? "Code carte élève (cantine)" : mode === "bus" ? "Code carte élève (bus)" : "Code carte élève ou QR tuteur"}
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
      {result ? (
        <ResultScreen
          result={result}
          direction={resultDirection}
          mode={pending ? "standard" : mode}
          onClose={closeResult}
          onSelectPersonne={(t) => {
            closeResult();
            setRemiseTuteur(t);
          }}
          onAlerteRouge={() => {
            closeResult();
            setAlerteNom("");
            setAlerteRouge(true);
          }}
        />
      ) : null}
    </div>
  );
}

function ResultScreen({
  result,
  direction,
  mode,
  onClose,
  onSelectPersonne,
  onAlerteRouge,
}: {
  result: ScanApiResponse;
  direction: Direction;
  mode: Mode;
  onClose: () => void;
  onSelectPersonne: (t: PersonneRecup) => void;
  onAlerteRouge: () => void;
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
      ? {
          wrap: "border-emerald-500 bg-emerald-50",
          icon: "bg-emerald-600",
          title: "text-emerald-800",
          titleText:
            mode === "cantine"
              ? "Repas accepté"
              : mode === "bus"
                ? result.sens === "DESCENTE"
                  ? "Descente enregistrée"
                  : "Montée enregistrée"
                : direction === "ENTRY"
                  ? "Entrée enregistrée"
                  : "Sortie confirmée",
          Icon: ShieldCheck,
        }
      : result.status === "ATTENTE_TUTEUR"
        ? { wrap: "border-amber-500 bg-amber-50", icon: "bg-amber-500", title: "text-amber-800", titleText: "Attente du tuteur", Icon: AlertTriangle }
        : {
            wrap: "border-red-500 bg-red-50",
            icon: "bg-red-600",
            title: "text-red-800",
            titleText: mode === "standard" ? "Accès refusé" : "Scan refusé",
            Icon: ShieldX,
          };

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
              {mode === "cantine" ? (
                <Utensils className="size-3.5" aria-hidden="true" />
              ) : mode === "bus" ? (
                <BusFront className="size-3.5" aria-hidden="true" />
              ) : direction === "ENTRY" ? (
                <LogIn className="size-3.5" aria-hidden="true" />
              ) : (
                <LogOut className="size-3.5" aria-hidden="true" />
              )}
              {mode === "cantine"
                ? `Cantine · ${formatHeureDakar(new Date().toISOString())}`
                : mode === "bus"
                  ? `${result.bus?.name ?? "Bus"}${result.sens ? ` · ${result.sens}` : ""}`
                  : `${direction === "ENTRY" ? "Entrée" : "Sortie"} · ${formatHeureDakar(new Date().toISOString())}`}
            </span>
            {eleve?.carteCode ? (
              <span className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 font-mono text-xs text-stone-600">
                {eleve.carteCode}
              </span>
            ) : null}
            {direction === "EXIT" && eleve?.sortieAutonome ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400 bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Sortie autonome autorisée (parent)
              </span>
            ) : null}
          </div>

          {mode === "cantine" && result.abonnement ? (
            <p className="mt-1 text-xs font-medium text-stone-600">
              Abonnement {result.abonnement.type === "MENSUEL" ? `mensuel (${result.abonnement.mois})` : "journalier"}
            </p>
          ) : null}
          {mode === "bus" && result.arret ? (
            <p className="mt-1 text-xs font-medium text-stone-600">Arrêt : {result.arret}</p>
          ) : null}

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

          {result.status === "ATTENTE_TUTEUR" ? (
            (() => {
              const personnes: PersonneRecup[] =
                result.personnes ??
                (result.tuteurs ?? []).map((t) => ({
                  type: "TUTEUR" as const,
                  id: t.id,
                  name: t.name,
                  relation: t.relation,
                  photoUrl: t.photoUrl,
                }));
              return (
                <div className="mt-3 w-full rounded-xl bg-white p-3 ring-1 ring-amber-200">
                  <p className="mb-2 text-center text-sm font-bold text-amber-900">
                    Personnes autorisées à récupérer — vérifiez la photo
                  </p>
                  {personnes.length > 0 ? (
                    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {personnes.map((p) => (
                        <li key={`${p.type}-${p.id}`}>
                          <button
                            type="button"
                            onClick={() => onSelectPersonne(p)}
                            className="flex w-full flex-col items-center rounded-lg bg-amber-50 p-2 text-center ring-1 ring-amber-200 transition hover:ring-2 hover:ring-emerald-400 active:scale-[0.98]"
                            aria-label={`Valider la remise à ${p.name}`}
                          >
                            <img
                              src={p.photoUrl}
                              alt={`Photo de ${p.name}`}
                              className="size-20 rounded-full object-cover ring-1 ring-amber-200"
                            />
                            <p className="mt-1 truncate text-xs font-bold">{p.name}</p>
                            <p className="text-[10px] text-stone-500">
                              {p.relation} · {p.type === "TUTEUR" ? "tuteur" : "autorisée"}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-center text-sm font-medium text-red-700">
                      Aucune personne autorisée enregistrée pour cet élève.
                    </p>
                  )}
                  <p className="mt-2 text-center text-xs font-bold text-amber-800">
                    Sortie bloquée : touchez la photo de la personne présente devant vous.
                  </p>
                  <Button
                    type="button"
                    onClick={onAlerteRouge}
                    className="mt-2 h-11 w-full bg-red-600 text-base font-bold text-white hover:bg-red-700"
                    aria-label="Alerter : personne non autorisée"
                  >
                    <ShieldX className="size-4" aria-hidden="true" />
                    Personne NON autorisée — alerter
                  </Button>
                </div>
              );
            })()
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
